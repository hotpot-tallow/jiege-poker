// Run the actual Worker with an isolated SQLite Durable Object. No Cloudflare
// account, production credentials, live tunnel or real room is used here.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { convertV4MiniflareOptions, Miniflare, Response } from 'miniflare'
import { publishLobby } from '../app/lobby.ts'

const config = JSON.parse(await readFile(new URL('wrangler.jsonc', import.meta.url), 'utf8'))
const pages = JSON.parse(await readFile(new URL('../pages/wrangler.jsonc', import.meta.url), 'utf8'))
const pagesScript = await readFile(new URL('../pages/public/_worker.js', import.meta.url), 'utf8')
assert.equal(pages.services[0].service, config.name)
const { outputText } = ts.transpileModule(await readFile(new URL(config.main, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
})
const key = randomBytes(32).toString('base64url')
const servers = new Map()
const requests = []
const gateway = {
  name: config.name,
  compatibilityDate: config.compatibility_date,
  modules: true, script: outputText,
  bindings: { UPDATE_KEY: key },
  durableObjects: { LOBBY: { className: 'Lobby', useSQLite: true } },
  outboundService(request) {
    const address = new URL(request.url)
    requests.push([address.pathname + address.search, request.headers.has('Authorization')])
    const instance = servers.get(address.origin)
    return instance ? Response.json({ instance }) : new Response(null, { status: 503 })
  },
}
const worker = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: 'pages-entry', compatibilityDate: pages.compatibility_date,
    modules: true, script: pagesScript,
    serviceBindings: { [pages.services[0].binding]: pages.services[0].service },
  }, gateway],
}))
try {
  const url = (await worker.ready).origin
  const visit = (path = '/') => fetch(url + path, { redirect: 'manual' })
  const update = (origin, instance, secret = key) =>
    publishLobby({ url, key: secret }, origin, instance, new AbortController().signal)
  const first = 'https://table-one.trycloudflare.com'
  const second = 'https://1a2b3c4d.r12.cpolar.top'
  const id1 = randomUUID(), id2 = randomUUID()
  const room = '/?room=001234'
  assert.equal((await visit()).status, 503)
  servers.set(first, id1)
  await assert.rejects(update(first, id1, 'x'.repeat(43)), /403/)
  for (const invalid of ['http://localhost', first + '.example.com', second + '.example.com', first + '/foo', 'https://example.com', 'http://abc.cpolar.top']) {
    await assert.rejects(update(invalid, id1), /400/)
  }
  assert.equal(requests.length, 0)
  await update(first, id1)
  const response = await visit(room + '&password=never-forward&next=https://example.com')
  assert.equal(response.status, 302)
  assert.equal(response.headers.get('location'), first + room)
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.equal((await visit('/?room=not-a-room')).headers.get('location'), first + '/')
  assert.equal((await visit('/_lobby')).status, 404)
  assert.equal((await visit('/worker-key.json')).status, 404)
  assert.equal((await visit('/_worker.js')).status, 404)
  const head = await fetch(url + room, { method: 'HEAD', redirect: 'manual' })
  assert.equal(head.headers.get('location'), first + room)
  await assert.rejects(update(second, id2), /503/)
  assert.equal((await visit()).headers.get('location'), first + '/')
  servers.delete(first)
  const off = await visit(room)
  assert.equal(off.status, 503)
  assert.equal(off.headers.get('location'), null)
  assert((await off.text()).includes('href="/?room=001234"'))
  servers.set(first, randomUUID())
  assert.equal((await visit()).status, 503)
  servers.set(second, id2)
  await update(second, id2)
  assert.equal((await visit()).headers.get('location'), second + '/')
  assert.equal((await visit(room)).headers.get('location'), second + room)
  assert(requests.every(([path, auth]) => path === '/healthz' && !auth))
  console.log('Pages → Worker passed: authorization, validated targets, room links, offline page and restart.')
} finally {
  await worker.dispose()
}
