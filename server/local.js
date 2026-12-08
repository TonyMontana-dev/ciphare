import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { BlobsServer } from '@netlify/blobs/server'
import { setEnvironmentContext } from '@netlify/blobs'
import shares from '../netlify/functions/shares.mjs'
import board from '../netlify/functions/board.mjs'
import cleanup from '../netlify/functions/cleanup.mjs'

export function localApi() {
  return {
    name: 'ciphare-local-api',
    async configureServer(vite) {
      const token = randomBytes(32).toString('hex')
      const blobs = new BlobsServer({ directory: '.netlify/local-blobs', token })
      const { address } = await blobs.start()
      setEnvironmentContext({
        siteID: 'ciphare-local',
        edgeURL: address,
        uncachedEdgeURL: address,
        token
      })
      // The filesystem emulator checks ETags and writes in separate operations.
      // Serialize local requests to give them the atomicity of hosted conditional writes.
      let pending = Promise.resolve()
      const run = (task) => {
        const result = pending.then(task)
        pending = result.catch(() => {})
        return result
      }
      const timer = setInterval(
        () => run(cleanup).catch(() => console.error('Local cleanup failed.')),
        3600000
      )
      timer.unref()
      vite.httpServer.once('close', () => {
        clearInterval(timer)
        void blobs.stop()
      })
      vite.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://' + req.headers.host)
        const handler = { '/api/shares': shares, '/api/board': board }[url.pathname]
        if (!handler) return next()
        try {
          const request = new Request(url, {
            method: req.method,
            headers: req.headers,
            body: ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req),
            duplex: 'half'
          })
          const response = await run(() => handler(request))
          res.writeHead(response.status, Object.fromEntries(response.headers))
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch {
          res.writeHead(503).end()
        }
      })
    }
  }
}
