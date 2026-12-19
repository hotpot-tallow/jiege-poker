// Explicit opt-in smoke test. Serves only a disposable game, opens no browser,
// uses random credentials, and closes the Quick Tunnel in finally.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { attachRooms } from '../server/index.js'
import { listen, project } from '../app/http.js'
import { connectTunnel, prepareBinary, checkRoute } from '../app/cloudflared.js'
import { defaults } from '../shared/protocol.js'
import { Peer } from './peer.js'

const lifetime = new AbortController()
const { signal } = lifetime
const binary = await prepareBinary(join(project, '.local'), signal)
let url: string | null = null
const base = () => url
const table = await listen(0, base)
const closeRooms = attachRooms(table.io, { inviteBase: base, dbPath: ':memory:' })
const peers: Peer[] = []
try {
  url = await connectTunnel(binary, table.address, signal, () => { url = null })
  assert(await checkRoute(url, table.instance, signal), 'Public URL did not resolve to this instance')
  const host = new Peer(table.address)
  const friend = new Peer(url)
  peers.push(host, friend)
  await Promise.all(peers.map(p => p.connect()))
  const password = randomBytes(12).toString('hex')
  await host.must({ type: 'create', name: '本地测试', settings: { ...defaults, seconds: 60 }, password })
  const { room, inviteBase } = await host.until(() => true)
  assert.equal(inviteBase, url)
  const page = await fetch(url + '/?room=' + room, { signal: AbortSignal.timeout(10000) })
  assert(page.ok && (await page.text()).includes('杰哥扑克'))
  await friend.must({ type: 'join', room, name: '外网测试', password, spectate: false })
  await host.must({ type: 'start' })
  const views = await Promise.all(peers.map(p => p.until(v => !!v.hand?.actor)))
  for (const v of views) {
    assert(v.hand!.players.every(p => p.cards.length === (p.id === v.me ? 2 : 0)))
  }
  const { hand, turnId } = views[0]
  friend.socket.disconnect()
  await host.until(v => v.members.some(m => m.id === views[1].me && !m.online))
  friend.state = undefined
  await friend.connect()
  await friend.must({ type: 'resume', ...friend.session! })
  const restored = await friend.until(v => v.me === views[1].me)
  assert.equal(restored.turnId, turnId)
  assert.equal(restored.deadline, views[1].deadline)
  assert.deepEqual(restored.hand, views[1].hand)
  const actor = peers.find(p => p.state!.me === hand!.actor)!
  await actor.must({ type: 'act', turnId, action: { type: 'raise', to: defaults.buyIn } })
  const other = actor === host ? friend : host
  const theirTurn = await other.until(v => v.hand?.actor === v.me)
  await other.must({ type: 'act', turnId: theirTurn.turnId, action: { type: 'call' } })
  const results = await Promise.all(peers.map(p => p.until(v => v.hand?.street === 'finished')))
  assert.deepEqual(results[0].hand!.awards, results[1].hand!.awards)
  assert.equal(results[1].hand!.pot, defaults.buyIn * 2)
  console.log('Public HTTPS, WebSocket, join, private cards, reconnect, all-in and matching results passed.')
} finally {
  for (const peer of peers) peer.socket.disconnect()
  lifetime.abort()
  closeRooms()
  await table.close()
}
