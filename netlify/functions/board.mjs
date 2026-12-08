import { listPosts, updateBoard } from '../../server/board.js'
import { check, endpoint, json } from '../../server/http.js'

export const config = {
  path: '/api/board',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] }
}

export default endpoint(async (request) => {
  if (request.method === 'GET') return Response.json(await listPosts())
  check(request.method === 'POST', 405, 'Use GET or POST.')
  return Response.json(await updateBoard(await json(request, 16384)))
})
