import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { isIP } from 'node:net'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server } from 'socket.io'
import express from 'express'
import type { ToClient, ToServer } from '../shared/protocol.js'

export const project = fileURLToPath(new URL('../', import.meta.url))
const dist = join(project, 'dist')

export async function listen(port: number, publicUrl: () => string | null, webRoot = dist) {
  if (!existsSync(join(webRoot, 'index.html'))) throw new Error('前端尚未生成，请先运行 npm run build。')
  const app = express()
  const http = createServer(app)
  const instance = randomUUID()
  const origins = new Set<string>()
  function allowed(host?: string, origin?: string) {
    const external = publicUrl()
    const local = 'http://' + host
    const remote = 'https://' + host
    return (origins.has(local) && (!origin || origin === local)) ||
      (external === remote && (!origin || origin === remote))
  }
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    if (!allowed(req.headers.host, req.headers.origin)) return res.sendStatus(403)
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Content-Security-Policy': [
        "default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
        "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
        "connect-src 'self' ws://" + req.headers.host + " wss://" + req.headers.host,
      ].join('; '),
      'Cache-Control': 'no-store',
    })
    next()
  })
  app.get('/healthz', (_, res) => { res.json({ instance }) })
  app.use(express.static(webRoot, {
    dotfiles: 'deny', index: 'index.html', redirect: false, cacheControl: false,
    setHeaders(res, path) {
      if (!path.endsWith('.html')) res.setHeader('Cache-Control', 'public, max-age=3600')
    },
  }))
  app.use((_req, res) => { res.sendStatus(404) })
  app.use(((err, _req, res, _next) => {
    res.sendStatus(err.status === 400 ? 400 : 500)
  }) as express.ErrorRequestHandler)

  const io = new Server<ToServer, ToClient>(http, {
    serveClient: false,
    maxHttpBufferSize: 8192,
    pingInterval: 20_000,
    pingTimeout: 60_000,
    perMessageDeflate: { threshold: 1024 },
    allowRequest(req, cb) { cb(null, allowed(req.headers.host, req.headers.origin)) },
  })
  // Only the local connector for this exact public host may provide a
  // visitor address. Use it for throttling only, never as a player identity.
  io.use((socket, next) => {
    const { address, headers } = socket.handshake
    if (address === '127.0.0.1' && publicUrl() === 'https://' + headers.host) {
      const cf = headers['cf-connecting-ip']
      let client: string | undefined
      if (typeof cf === 'string') {
        client = isIP(cf) ? cf : undefined
      } else {
        const xff = headers['x-forwarded-for']
        if (typeof xff === 'string') {
          const first = xff.split(',')[0]?.trim()
          if (first && isIP(first)) client = first
        }
      }
      socket.data.entrySource = 'tunnel:' + (client ?? 'unknown')
    }
    next()
  })
  http.listen(port, '127.0.0.1')
  await once(http, 'listening')
  const addr = http.address()
  if (!addr || typeof addr === 'string') throw new Error('无法获取本机端口')
  const address = 'http://127.0.0.1:' + addr.port
  origins.add(address)
  origins.add('http://localhost:' + addr.port)
  return { address, instance, io, close: () => io.close() }
}
