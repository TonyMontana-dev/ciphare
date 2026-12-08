import { createKeys, fingerprint, recipientKeys, seal, unseal, PUBLIC_BYTES } from './crypto.js'
import { lockKey, unlockKey, KEYFILE_BYTES } from './keyfile.js'
import { api, element, jsonPost, status, submit } from './ui.js'
import { SHARE_ID } from '../shared/format.js'

const route = location.pathname.replace(/^\/|\/$/g, '') || 'encode'
const section = ['encode', 'decode', 'keys', 'community'].includes(route) ? element(route) : null
if (section) {
  section.hidden = false
  document.title = section.querySelector('h1').textContent + ' · CIPHARE'
  document.querySelector('nav a[href="/' + route + '"]').setAttribute('aria-current', 'page')
} else {
  status('This page or legacy share is unavailable.')
}

const urls = new Set()
function clearResult(id) {
  for (const link of element(id).querySelectorAll('a[download]')) {
    URL.revokeObjectURL(link.href)
    urls.delete(link.href)
  }
  element(id).replaceChildren()
}

function download(id, name, blob, label) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(blob)
  urls.add(link.href)
  link.textContent = label
  link.className = 'download'
  element(id).append(link)
}

window.addEventListener('pagehide', (event) => {
  if (!event.persisted) for (const url of urls) URL.revokeObjectURL(url)
})

async function readKey(id, size) {
  const file = element(id).files[0]
  if (!file || file.size !== size) throw new Error('Choose a matching CIPHARE key file.')
  return new Uint8Array(await file.arrayBuffer())
}

submit(element('key-form'), async () => {
  clearResult('key-result')
  if (element('pass').value !== element('confirm-pass').value)
    throw new Error('Passphrases must match.')
  const { seed, publicKey } = createKeys()
  try {
    const wrapped = await lockKey(seed, element('pass').value)
    const hash = await fingerprint(publicKey)
    const name = 'ciphare-' + hash.slice(0, 12)
    download('key-result', name + '.cprivate', wrapped, 'Save private key')
    download('key-result', name + '.cpublic', new Blob([publicKey]), 'Save public key')
    const info = document.createElement('p')
    info.className = 'fingerprint'
    info.textContent = 'Public key fingerprint · ' + hash
    element('key-result').append(info)
    element('key-form').reset()
  } finally {
    seed.fill(0)
  }
})

let recipient
element('public-file').addEventListener('change', async () => {
  const file = element('public-file').files[0]
  recipient = undefined
  element('verify').textContent = ''
  try {
    const publicKey = await readKey('public-file', PUBLIC_BYTES)
    const hash = await fingerprint(publicKey)
    if (file !== element('public-file').files[0]) return
    recipient = { file, publicKey, hash }
    element('verify').textContent =
      'Verify this fingerprint with your recipient through a trusted channel: ' + hash
  } catch (error) {
    status(error.message)
  }
})

submit(element('send-form'), async () => {
  element('send-result').hidden = true
  if (!recipient || recipient.file !== element('public-file').files[0])
    throw new Error('Select the recipient’s public key and check its fingerprint.')
  const { publicKey, hash } = recipient
  const envelope = await seal(element('payload').files[0], publicKey)
  const response = await api('shares', {
    method: 'POST',
    body: envelope,
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Ciphare-Ttl': element('ttl').value,
      'X-Ciphare-Downloads': element('reads').value
    }
  })
  const { id } = await response.json()
  element('share-link').value =
    location.origin +
    '/decode#' +
    [id, hash, await fingerprint(envelope)].join('.')
  element('send-result').hidden = false
})

if (route === 'decode' && location.hash) {
  element('received-link').value = location.href
  history.replaceState(null, '', location.pathname)
}

function shareDetails(value) {
  const url = new URL(value)
  const [id, recipient, digest, ...rest] = url.hash.slice(1).split('.')
  if (
    url.origin !== location.origin ||
    !['/decode', '/decode/'].includes(url.pathname) ||
    !SHARE_ID.test(id) ||
    !/^[a-f0-9]{64}$/.test(recipient) ||
    !/^[a-f0-9]{64}$/.test(digest) ||
    rest.length
  )
    throw new Error('Enter a complete CIPHARE share link from this site.')
  return { id, recipient, digest }
}

submit(element('receive-form'), async () => {
  clearResult('receive-result')
  const share = shareDetails(element('received-link').value)
  const seed = await unlockKey(
    await readKey('private-file', KEYFILE_BYTES),
    element('unlock').value
  )
  element('unlock').value = ''
  const { publicKey, secretKey } = recipientKeys(seed)
  seed.fill(0)
  try {
    if ((await fingerprint(publicKey)) !== share.recipient)
      throw new Error('This private key belongs to a different recipient.')
    const response = await api('shares', jsonPost({ id: share.id }))
    const envelope = new Uint8Array(await response.arrayBuffer())
    if ((await fingerprint(envelope)) !== share.digest)
      throw new Error('The encrypted file does not match the share link.')
    const { name, blob } = await unseal(envelope, secretKey)
    download('receive-result', name, blob, 'Save ' + name)
  } finally {
    secretKey.fill(0)
  }
})

if (route === 'community') {
  import('./board.js')
    .then((module) => module.startBoard())
    .catch(() => status('Unable to load the board.'))
}
if (!crypto.subtle) {
  for (const button of document.querySelectorAll('form button')) button.disabled = true
  status('Open CIPHARE over HTTPS or localhost to enable browser cryptography.')
}
