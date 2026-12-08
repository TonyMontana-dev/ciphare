import { randomBytes } from 'node:crypto'
import { MAX_ENVELOPE, SHARE_ID, TTL_SECONDS, validEnvelope } from '../../shared/format.js'
import { body, check, endpoint, HttpError, json, store } from '../../server/http.js'

export const config = {
  path: '/api/shares',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] }
}

export default endpoint(async (request) => {
  check(request.method === 'POST', 405, 'Use POST.')
  const shares = store('shares')
  if (request.headers.get('content-type') === 'application/octet-stream') {
    const ttl = Number(request.headers.get('x-ciphare-ttl'))
    const readsHeader = request.headers.get('x-ciphare-downloads')
    const reads = Number(readsHeader)
    check(
      TTL_SECONDS.includes(ttl) && /^\d{1,2}$/.test(readsHeader) && reads <= 20,
      400,
      'Invalid expiry or download limit.'
    )
    const envelope = await body(request, 'application/octet-stream', MAX_ENVELOPE)
    check(validEnvelope(envelope), 400, 'Invalid encrypted file.')
    const id = Date.now() + ttl * 1000 + '-' + randomBytes(24).toString('hex')
    const saved = await shares.set(id, new Blob([Uint8Array.of(reads), envelope]), {
      onlyIfNew: true
    })
    check(saved.modified, 503, 'Please try again.')
    return Response.json({ id }, { status: 201 })
  }

  const { id } = await json(request, 128)
  check(typeof id === 'string' && SHARE_ID.test(id), 400, 'Invalid share.')
  const expiry = Number(id.slice(0, 13))
  for (let attempt = 0; attempt < 4; attempt++) {
    check(expiry > Date.now(), 404, 'Share expired or unavailable.')
    const entry = await shares.getWithMetadata(id, { type: 'arrayBuffer' })
    check(
      entry && entry.data.byteLength > 1 && expiry > Date.now(),
      404,
      'Share expired or unavailable.'
    )
    const record = new Uint8Array(entry.data)
    if (record[0] > 0) {
      // The count lives in the body so each decrement changes its ETag.
      // Atomically replace the last copy with an empty tombstone.
      const next =
        record[0] === 1
          ? new Blob([])
          : new Blob([Uint8Array.of(record[0] - 1), record.subarray(1)])
      const result = await shares.set(id, next, { onlyIfMatch: entry.etag })
      if (!result.modified) continue
    }
    check(expiry > Date.now(), 404, 'Share expired or unavailable.')
    return new Response(record.subarray(1), {
      headers: { 'Content-Type': 'application/octet-stream' }
    })
  }
  throw new HttpError(409, 'Share busy. Try again.')
})
