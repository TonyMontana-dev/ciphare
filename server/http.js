import { getStore } from '@netlify/blobs'

export const store = (name) => getStore({ name: 'ciphare-v1-' + name, consistency: 'strong' })

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function check(condition, status, message) {
  if (!condition) throw new HttpError(status, message)
}

export function endpoint(handler) {
  return async (request) => {
    let response
    try {
      const origin = request.headers.get('origin')
      check(!origin || origin === new URL(request.url).origin, 403, 'Cross-origin access denied.')
      response = await handler(request)
    } catch (error) {
      response =
        error instanceof HttpError
          ? Response.json({ error: error.message }, { status: error.status })
          : Response.json({ error: 'Service unavailable.' }, { status: 503 })
    }
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set('X-Content-Type-Options', 'nosniff')
    return response
  }
}

export async function body(request, type, limit) {
  check(
    request.headers.get('content-type')?.split(';')[0] === type,
    415,
    'Unsupported content type.'
  )
  check(Number(request.headers.get('content-length')) <= limit, 413, 'Request too large.')
  check(request.body, 400, 'Missing body.')
  const reader = request.body.getReader()
  const chunks = []
  let length = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.length
    if (length > limit) {
      await reader.cancel()
      throw new HttpError(413, 'Request too large.')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks, length)
}

export async function json(request, limit) {
  const bytes = await body(request, 'application/json', limit)
  try {
    const data = JSON.parse(bytes.toString('utf8'))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {}
  throw new HttpError(400, 'Invalid JSON object.')
}
