import assert from 'node:assert/strict'
import { before, after, test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setEnvironmentContext } from '@netlify/blobs'
import { BlobsServer } from '@netlify/blobs/server'
import shares from '../netlify/functions/shares.mjs'
import board from '../netlify/functions/board.mjs'
import cleanup from '../netlify/functions/cleanup.mjs'
import { store } from '../server/http.js'
import { createKeys, seal } from '../web/crypto.js'

let server, directory, envelope
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'ciphare-test-'))
  const token = randomUUID()
  server = new BlobsServer({ directory, token })
  const { address } = await server.start()
  setEnvironmentContext({
    siteID: 'ciphare-test',
    token,
    edgeURL: address,
    uncachedEdgeURL: address
  })
  envelope = await seal(new File(['secret'], 'note'), createKeys().publicKey)
})
after(async () => {
  await server?.stop()
  if (directory) await rm(directory, { recursive: true, force: true })
})

function request(body, headers = {}) {
  return new Request('https://ciphare.example/api', { method: 'POST', headers, body })
}
function json(value) {
  return request(JSON.stringify(value), { 'Content-Type': 'application/json' })
}
async function upload(reads) {
  const response = await shares(
    request(envelope, {
      'Content-Type': 'application/octet-stream',
      'x-ciphare-ttl': '600',
      'x-ciphare-downloads': String(reads)
    })
  )
  assert.equal(response.status, 201)
  return (await response.json()).id
}

test('limited, unlimited, expired and oversized shares', async () => {
  for (const reads of [1, 2, 0]) {
    const id = await upload(reads)
    for (let i = 0; i < (reads || 3); i++) {
      const response = await shares(json({ id }))
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(new Uint8Array(await response.arrayBuffer()), envelope)
    }
    if (reads) assert.equal((await shares(json({ id }))).status, 404)
  }
  const expired = '1000000000000-' + '0'.repeat(48)
  const storage = store('shares')
  await storage.set(expired, new Blob([Uint8Array.of(0), envelope]))
  assert.equal((await shares(json({ id: expired }))).status, 404)
  await cleanup()
  assert.equal(await storage.get(expired), null)
  assert.equal((await shares(json({ id: '../board' }))).status, 400)
  assert.equal(
    (await shares(request('x'.repeat(129), { 'content-type': 'application/json' }))).status,
    413
  )
})

test('two readers competing for the final copy release it once', async (t) => {
  const id = await upload(1)
  // Synchronize the competing reads, then serialize conditional writes as the hosted
  // service does. The local filesystem emulator itself has a check/write race.
  const prototype = Object.getPrototypeOf(store('shares'))
  const original = prototype.set
  let ready,
    writes = Promise.resolve(),
    count = 0
  const both = new Promise((resolve) => {
    ready = resolve
  })
  t.mock.method(prototype, 'set', async function (...args) {
    if (++count === 2) ready()
    await both
    const result = writes.then(() => original.apply(this, args))
    writes = result.catch(() => {})
    return result
  })
  const responses = await Promise.all([shares(json({ id })), shares(json({ id }))])
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 404])
})

test('board creation, comments, likes, authorized deletion, expiry and safe projection', async () => {
  const post = { action: 'post', title: 'Topic', author: 'A', days: 1, content: 'Public' }
  const created = await (await board(json(post))).json()
  assert.ok(created.token)
  const reply = await (await board(json({ ...post, action: 'comment', post: created.id }))).json()
  assert.ok(reply.token)
  const listed = async () => (await board(new Request('https://ciphare.example/api'))).json()
  assert.equal((await board(json({ action: 'like', post: created.id }))).status, 200)
  const [item] = await listed()
  assert.equal(item.likes, 1)
  assert.equal(item.comments[0].id, reply.id)
  assert.ok(!('owner' in item) && !('owner' in item.comments[0]))
  const deletion = { action: 'delete', post: created.id }
  assert.equal((await board(json({ ...deletion, token: reply.token }))).status, 403)
  assert.equal(
    (await board(json({ ...deletion, comment: reply.id, token: reply.token }))).status,
    200
  )
  assert.equal((await board(json({ ...deletion, token: created.token }))).status, 200)
  assert.deepEqual(await listed(), [])
  await store('board').setJSON('posts', [{ ...item, expires: 0 }])
  await cleanup()
  assert.deepEqual(await store('board').get('posts', { type: 'json' }), [])
  assert.equal((await board(request('{}', { origin: 'https://other.example' }))).status, 403)
})
