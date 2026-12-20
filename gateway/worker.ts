import { DurableObject } from 'cloudflare:workers'

interface Route {
  origin: string
  instance: string
}

interface Env {
  LOBBY: DurableObjectNamespace<Lobby>
  UPDATE_KEY: string
}

// One strongly consistent record. No rooms, game credentials or cards live here.
export class Lobby extends DurableObject<Env> {
  async setRoute(route: Route) {
    await this.ctx.storage.put('game', route)
  }
  async getRoute() {
    return this.ctx.storage.get<Route>('game')
  }
}

const safeHeaders = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
}
const validOrigin = /^https:\/\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.){1,4}cpolar\.(?:top|cn|io))$/
const validInstance = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

function offline(url: string, head: boolean) {
  const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>杰哥扑克 · 等待开桌</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;background:radial-gradient(ellipse at top,#124b42,#061718 85%);color:#fff4d8;text-align:center;font:16px system-ui,sans-serif}
main{max-width:26rem;padding:2rem}b{color:#efce87;font-size:54px}h1{margin:6px 0 24px;letter-spacing:.1em}p{line-height:1.7;color:#b9d6cd;margin-bottom:32px}a{display:inline-block;padding:13px 42px;background:#f2cc83;color:#182522;text-decoration:none;border-radius:14px;font-weight:700}
</style><main><b>♠</b><h1>杰哥扑克</h1><h2>暂时连不上牌桌</h2>
<p>房主可能还没开桌，或正在连接网络。<br>保留这个网址，稍后再试。</p><a href="${url}">重新连接</a></main></html>`
  return new Response(head ? null : page, {
    status: 503, headers: { ...safeHeaders, 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '10' },
  })
}

async function health(route: Route) {
  try {
    const response = await fetch(route.origin + '/healthz', {
      redirect: 'manual', signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'JiegePoker-Gateway/1.0', 'Cache-Control': 'no-cache' },
    })
    if (!response.ok) return 'http-' + response.status
    return (await response.json<{ instance: string }>()).instance === route.instance ? 'ok' : 'mismatch'
  } catch (e) { return e instanceof Error ? e.name : 'network' }
}

export default {
  async fetch(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url)
    const reply = (status: number) => new Response(null, { status, headers: safeHeaders })
    if (pathname === '/_lobby' && request.method === 'PUT') {
      const auth = request.headers.get('Authorization') ?? ''
      if (!env.UPDATE_KEY || !/^Bearer [\w-]{43}$/.test(auth)) return reply(403)
      const bytes = new TextEncoder()
      if (!crypto.subtle.timingSafeEqual(bytes.encode(auth), bytes.encode('Bearer ' + env.UPDATE_KEY))) return reply(403)
      const origin = request.headers.get('X-Game-Origin') ?? ''
      const instance = request.headers.get('X-Game-Instance') ?? ''
      if (origin.length > 120 || !validOrigin.test(origin) || !validInstance.test(instance)) return reply(400)
      const route = { origin, instance }
      const status = await health(route)
      if (status !== 'ok') return new Response(null, { status: 503, headers: { ...safeHeaders, 'X-Lobby-Check': status } })
      await env.LOBBY.getByName('main').setRoute(route)
      return reply(204)
    }
    if (pathname !== '/') return reply(404)
    if (request.method !== 'GET' && request.method !== 'HEAD') return reply(405)
    const room = searchParams.get('room')
    const path = room && /^\d{6}$/.test(room) ? '/?room=' + room : '/'
    try {
      const route = await env.LOBBY.getByName('main').getRoute()
      // A stopped or recycled tunnel must never send visitors to a different server.
      if (route && validOrigin.test(route.origin) && await health(route) === 'ok') {
        return new Response(null, { status: 302, headers: { ...safeHeaders, Location: route.origin + path } })
      }
    } catch { /* Present a useful retry page even if storage is unavailable. */ }
    return offline(path, request.method === 'HEAD')
  },
} satisfies ExportedHandler<Env>
