import { ml_kem1024 as kem } from '@noble/post-quantum/ml-kem.js'
import {
  MAGIC,
  KEM_BYTES,
  HEADER_BYTES,
  MAX_FILE,
  MAX_NAME,
  validEnvelope
} from '../shared/format.js'

export const PUBLIC_BYTES = kem.lengths.publicKey
export const SECRET_BYTES = kem.lengths.seed
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function createKeys() {
  const seed = crypto.getRandomValues(new Uint8Array(SECRET_BYTES))
  const { publicKey, secretKey } = kem.keygen(seed)
  secretKey.fill(0)
  return { seed, publicKey }
}

export async function fingerprint(data) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function recipientKeys(seed) {
  if (seed.length !== SECRET_BYTES) throw new Error('Choose a CIPHARE private key.')
  return kem.keygen(seed)
}

async function aesKey(secret, usage) {
  try {
    return await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, [usage])
  } finally {
    secret.fill(0)
  }
}

export async function seal(file, publicKey) {
  if (file.size > MAX_FILE) throw new Error('Choose a file up to 2 MiB.')
  const name = encoder.encode(file.name)
  if (!name.length || name.length > MAX_NAME) throw new Error('File name is too long or empty.')
  const { cipherText, sharedSecret } = kem.encapsulate(publicKey)
  const key = await aesKey(sharedSecret, 'encrypt')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const header = new Uint8Array(HEADER_BYTES)
  header.set(MAGIC)
  header.set(cipherText, MAGIC.length)
  header.set(iv, MAGIC.length + KEM_BYTES)
  const plain = new Uint8Array(2 + name.length + file.size)
  new DataView(plain.buffer).setUint16(0, name.length)
  plain.set(name, 2)
  plain.set(new Uint8Array(await file.arrayBuffer()), 2 + name.length)
  try {
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: header, tagLength: 128 },
      key,
      plain
    )
    return new Uint8Array(await new Blob([header, encrypted]).arrayBuffer())
  } finally {
    plain.fill(0)
  }
}

export async function unseal(bytes, secretKey) {
  if (!validEnvelope(bytes)) throw new Error('Invalid CIPHARE file.')
  const header = bytes.subarray(0, HEADER_BYTES)
  const secret = kem.decapsulate(header.subarray(MAGIC.length, MAGIC.length + KEM_BYTES), secretKey)
  const key = await aesKey(secret, 'decrypt')
  const plain = new Uint8Array(
    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: header.subarray(-12),
        additionalData: header,
        tagLength: 128
      },
      key,
      bytes.subarray(HEADER_BYTES)
    )
  )
  try {
    const size = new DataView(plain.buffer).getUint16(0)
    if (!size || size > MAX_NAME || plain.length < size + 2 || plain.length - size - 2 > MAX_FILE)
      throw new Error('Invalid encrypted file.')
    const name =
      decoder
        .decode(plain.subarray(2, 2 + size))
        .replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_')
        .replace(/^[. ]+|[. ]+$/g, '') || 'download'
    return {
      name,
      blob: new Blob([plain.subarray(size + 2)], { type: 'application/octet-stream' })
    }
  } finally {
    plain.fill(0)
  }
}
