import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { join } from 'node:path'
import { io } from 'socket.io-client'
import { checkRoute, quickUrl } from '../app/cloudflared.js'
import { cpolarUrl, normalizeRegion } from '../app/cpolar.js'
import { listen, project } from '../app/http.js'

describe('launcher and HTTP boundary', () => {
  let table: Awaited<ReturnType<typeof listen>>
  const signal = new AbortController().signal
  beforeAll(async () => {
    table = await listen(0, () => null, join(project, 'designs/astra'))
  })
  afterAll(async () => { await table?.close() })
  it('pins the Cloudflare host and checks the actual server identity', async () => {
    expect(quickUrl(' |  https://abc-123.trycloudflare.com  | ')).toBe('https://abc-123.trycloudflare.com')
    expect(quickUrl('https://abc.trycloudflare.com.other.example/')).toBeUndefined()
    expect(quickUrl('https://api.trycloudflare.com:9000/')).toBeUndefined()
    expect(await checkRoute(table.address, table.instance, signal, 1)).toBe(true)
    expect(await checkRoute(table.address, 'wrong-instance', signal, 1)).toBe(false)
    expect(cpolarUrl('[:tunnel] Tunnel established at https://1a2b3c4d.r12.cpolar.top')).toBe('https://1a2b3c4d.r12.cpolar.top')
    expect(cpolarUrl('Tunnel established at https://ab12.r3.nas.cpolar.cn')).toBe('https://ab12.r3.nas.cpolar.cn')
    expect(cpolarUrl('http://1a2b3c4d.r12.cpolar.top')).toBeUndefined()
    expect(cpolarUrl('https://1a2b3c4d.cpolar.top.evil.example/')).toBeUndefined()
    expect(normalizeRegion('cn')).toBe('cn')
    expect(normalizeRegion('invalid')).toBe('cn_top')
  })
  it('serves the static entry and denies unrelated local files and foreign origins', async () => {
    const home = await fetch(table.address + '/?room=123456')
    expect(home.status).toBe(200)
    expect(home.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    for (const path of ['/package.json', '/.local/results.sqlite', '/app/main.ts', '/.git/config']) {
      expect((await fetch(table.address + path)).status).toBe(404)
    }
    for (const path of ['/', '/socket.io/?EIO=4&transport=polling']) {
      expect((await fetch(table.address + path, { headers: { origin: 'https://example.org' } })).status).toBe(403)
    }
  })
  it('separates visitor rate limits on the active tunnel and ignores visitor headers on local requests', async () => {
    const origin = 'https://test-only.trycloudflare.com'
    const app = await listen(0, () => origin, join(project, 'designs/astra'))
    async function source(viaTunnel: boolean, client: string) {
      const base = viaTunnel ? origin : app.address
      const peer = io(app.address, {
        transports: ['websocket'], forceNew: true, autoConnect: false, reconnection: false,
        extraHeaders: { Host: new URL(base).host, Origin: base, 'CF-Connecting-IP': client },
      })
      try {
        return await new Promise<string | undefined>((resolve, reject) => {
          app.io.once('connection', socket => resolve(socket.data.entrySource))
          peer.once('connect_error', reject)
          peer.connect()
        })
      } finally { peer.disconnect() }
    }
    try {
      expect(await source(false, '192.0.2.1')).toBeUndefined()
      expect(await source(true, '192.0.2.1')).toBe('tunnel:192.0.2.1')
      expect(await source(true, '2001:db8::1')).toBe('tunnel:2001:db8::1')
      expect(await source(true, '192.0.2.1, 192.0.2.2')).toBe('tunnel:unknown')
      const xffPeer = io(app.address, {
        transports: ['websocket'], forceNew: true, autoConnect: false, reconnection: false,
        extraHeaders: { Host: new URL(origin).host, Origin: origin, 'X-Forwarded-For': '198.51.100.8, 10.0.0.1' },
      })
      try {
        const xffSource = await new Promise<string | undefined>((resolve, reject) => {
          app.io.once('connection', socket => resolve(socket.data.entrySource))
          xffPeer.once('connect_error', reject)
          xffPeer.connect()
        })
        expect(xffSource).toBe('tunnel:198.51.100.8')
      } finally { xffPeer.disconnect() }
    } finally { await app.close() }
  })
})
