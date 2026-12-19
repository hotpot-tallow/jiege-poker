import { afterEach, beforeEach, expect, it } from 'vitest'
import { join } from 'node:path'
import { listen, project } from '../app/http.js'
import { attachRooms } from '../server/index.js'
import { defaults, type RoomView } from '../shared/protocol.js'
import { Peer } from './peer.js'

let table: Awaited<ReturnType<typeof listen>>
let cleanup: () => void
const players: Peer[] = []
const password = 'test-only-456'
const web = 'https://test-only.trycloudflare.com'
const ready = (v: RoomView) => Boolean(v.hand?.actor)
async function client(polling = false) {
  const p = new Peer(table.address, polling)
  players.push(p)
  await p.connect()
  return p
}
async function room(seats: number) {
  const host = await client()
  await host.must({ type: 'create', name: '杰哥', password, settings: { ...defaults, maxPlayers: seats } })
  const { room } = await host.until(() => true)
  expect(room).toMatch(/^\d{6}$/)
  expect(host.state?.inviteBase).toBe(web)
  return { host, room }
}
beforeEach(async () => {
  table = await listen(0, () => web, join(project, 'designs/astra'))
  cleanup = attachRooms(table.io, { inviteBase: () => web, dbPath: ':memory:' })
})
afterEach(async () => {
  for (const peer of players.splice(0)) peer.socket.disconnect()
  cleanup?.()
  await table?.close()
})

it('nine seats, observer privacy, simultaneous commands and a complete multiway hand', async () => {
  const { host, room: id } = await room(9)
  const join = { type: 'join', room: id, name: '小北', password, spectate: false } as const
  const guest = await client(true)
  expect((await guest.send({ ...join, password: 'incorrect' })).ok).toBe(false)
  await guest.must(join)
  const others = await Promise.all(Array.from({ length: 7 }, async (_, i) => {
    const peer = await client()
    await peer.must({ ...join, name: '牌友' + i })
    return peer
  }))
  const seated = [host, guest, ...others]
  const watcher = await client()
  await watcher.must({ ...join, name: '观众', spectate: true })
  expect((await watcher.send({ type: 'start' })).ok).toBe(false)
  await host.until(v => v.members.length === 10)
  await host.must({ type: 'start' })
  const views = await Promise.all(seated.map(peer => peer.until(ready)))
  const spectated = await watcher.until(ready)
  expect(spectated.hand!.players.every(p => !p.cards.length)).toBe(true)
  expect(spectated.hand!.legal).toBeNull()
  const dealt = new Set<string>()
  for (const v of views) {
    expect(v.hand!.players).toHaveLength(9)
    expect(v.hand!.legal !== null).toBe(v.hand!.actor === v.me)
    const payload = JSON.stringify(v)
    expect(payload).not.toContain(password)
    for (const p of seated) expect(payload).not.toContain(p.session!.token)
    for (const p of v.hand!.players) {
      expect(p.cards).toHaveLength(p.id === v.me ? 2 : 0)
      for (const c of p.cards) dealt.add(c)
    }
  }
  expect(dealt.size).toBe(18)
  const actor = seated.find(p => p.state!.me === views[0].hand!.actor)!
  const cmd = { type: 'act', turnId: views[0].turnId, action: { type: 'call' } } as const
  expect((await watcher.send(cmd)).ok).toBe(false)
  const answers = await Promise.all([actor.send(cmd), actor.send(cmd)])
  expect(answers.filter(r => r.ok)).toHaveLength(1)
  let prev = cmd.turnId
  for (let i = 0; i < 40; i++) {
    const v = await host.until(s => s.turnId !== prev || s.hand?.street === 'finished')
    if (v.hand!.street === 'finished') break
    const next = seated.find(p => p.state!.me === v.hand!.actor)!
    const turn = await next.until(s => s.turnId === v.turnId)
    await next.must({ type: 'act', turnId: v.turnId, action: { type: turn.hand!.legal!.call ? 'call' : 'check' } })
    prev = v.turnId
  }
  const done = await watcher.until(v => v.hand?.street === 'finished')
  expect(done.hand!.board).toHaveLength(5)
  expect(done.hand!.pot).toBe(9 * defaults.smallBlind * 2)
  expect(done.members.reduce((n, p) => n + p.stack, 0)).toBe(9 * defaults.buyIn)
  expect(done.history[0].handNo).toBe(1)
})

it.each([false, true])('settles immediately when a live opponent leaves out of turn (after raise: %s)', async raised => {
  const { host, room: id } = await room(2)
  const guest = await client(true)
  await guest.must({ type: 'join', room: id, password, name: '大盲', spectate: false })
  const guestId = (await guest.until(() => true)).me
  if (raised) await host.must({ type: 'rebuy', playerId: guestId })
  await host.must({ type: 'start' })
  let turn = await host.until(ready)
  if (raised) {
    await host.must({ type: 'act', turnId: turn.turnId, action: { type: 'call' } })
    const bb = await guest.until(v => v.hand?.actor === v.me)
    await guest.must({ type: 'act', turnId: bb.turnId, action: { type: 'raise', to: 2500 } })
    turn = await host.until(v => v.hand?.actor === v.me && v.turnId !== turn.turnId)
  }
  await guest.must({ type: 'leave' })
  const done = await host.until(v => v.members.length === 1)
  expect(done.hand?.street).toBe('finished')
  expect(done.hand?.awards.map(a => a.id)).toEqual([done.me])
  expect(done.hand?.players.find(p => p.id === guestId)).toMatchObject({ folded: true, cards: [] })
  expect(done.deadline).toBeNull()
  expect(done.members[0].stack).toBe(defaults.buyIn + (raised ? 20 : 10))
  expect(done.departed).toEqual([{
    id: guestId, name: '大盲', totalBuyIn: raised ? 4000 : 2000, stack: raised ? 3980 : 1990,
  }])
  expect((await host.send({ type: 'act', turnId: turn.turnId, action: { type: 'call' } })).ok).toBe(false)
})

it('preserves an all-in claim and posts the actual payout to the departed seat', async () => {
  const { host, room: id } = await room(2)
  const guest = await client()
  await guest.must({ type: 'join', room: id, password, name: '客人', spectate: false })
  await host.must({ type: 'start' })
  const opening = await host.until(ready)
  await host.must({ type: 'act', turnId: opening.turnId, action: { type: 'raise', to: 2000 } })
  const turn = await guest.until(v => v.hand?.actor === v.me)
  await host.must({ type: 'leave' })
  const after = await guest.until(v => v.members.length === 1)
  expect(after.deadline).toEqual(turn.deadline)
  expect(after.turnId).toEqual(turn.turnId)
  expect(after.departed[0].stack).toBe(2000)
  await guest.must({ type: 'act', turnId: turn.turnId, action: { type: 'call' } })
  const done = await guest.until(v => v.hand?.street === 'finished')
  expect(done.hand?.board).toHaveLength(5)
  expect(done.hand?.players.find(p => p.id === opening.me)?.folded).toBe(false)
  expect(done.departed[0].stack).toBe(done.hand!.players.find(p => p.id === opening.me)!.stack)
  expect(done.members[0].stack + done.departed[0].stack).toBe(4000)
})

it('does not force a second consecutive big blind on transition to heads-up', async () => {
  const { host, room: id } = await room(3)
  const sb = await client()
  const bb = await client()
  await sb.must({ type: 'join', room: id, password, name: '小盲', spectate: false })
  await bb.must({ type: 'join', room: id, password, name: '大盲', spectate: false })
  await host.must({ type: 'start' })
  const first = await host.until(ready)
  expect(first.hand!.actor).toBe(first.me)
  await host.must({ type: 'act', turnId: first.turnId, action: { type: 'fold' } })
  const second = await sb.until(v => v.hand?.actor === v.me)
  await sb.must({ type: 'act', turnId: second.turnId, action: { type: 'fold' } })
  await host.until(v => v.hand?.street === 'finished')
  await host.must({ type: 'leave' })
  await sb.until(v => v.host === v.me)
  await sb.must({ type: 'start' })
  const headsUp = await sb.until(v => v.handNo === 2)
  expect(headsUp.hand!.dealer).toBe(first.hand!.bb)
  expect(headsUp.hand!.bb).toBe(first.hand!.sb)
})

it('restores a private seat after disconnect, rejects stale actions and rotates the button', async () => {
  const { host, room: id } = await room(2)
  const guest = await client()
  await guest.must({ type: 'join', room: id, password, name: '小南', spectate: false })
  await host.must({ type: 'start' })
  const first = await guest.until(ready)
  const cards = first.hand!.players.find(p => p.id === first.me)!.cards
  guest.socket.disconnect()
  const restored = await client()
  expect((await restored.send({ type: 'resume', room: id, token: 'invalid' })).ok).toBe(false)
  await restored.must({ type: 'resume', ...guest.session! })
  const view = await restored.until(ready)
  expect(view.me).toBe(first.me)
  expect(view.hand!.players.find(p => p.id === view.me)!.cards).toEqual(cards)
  const actor = view.hand!.actor === view.me ? restored : host
  const old = { type: 'act', turnId: view.turnId, action: { type: 'fold' } } as const
  await actor.must(old)
  const won = await host.until(v => v.hand?.street === 'finished')
  expect(won.hand!.players.find(p => p.id !== won.me)!.cards).toHaveLength(0)
  await host.must({ type: 'start' })
  const second = await host.until(v => v.handNo === 2)
  expect(second.hand!.dealer).not.toBe(first.hand!.dealer)
  expect((await actor.send(old)).ok).toBe(false)
})
