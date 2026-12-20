import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Server } from 'socket.io'
import { afterEach, expect, it, vi } from 'vitest'
import type { Action, Card, HandStart } from '../shared/game.js'
import { chatLength, chatLimit, defaults, reactions, type ChatMessage, type Reply, type RoomView, type Session, type ToClient, type ToServer } from '../shared/protocol.js'
import { attachRoomHandlers } from './rooms.js'

const password = '好友局口令123'
const settings = { ...defaults, seconds: 15, maxPlayers: 3 }
const stops: (() => void)[] = []
const files: { directory: string; path: string }[] = []

class Peer extends EventEmitter {
  readonly handshake: { address: string }
  readonly states: RoomView[] = []
  readonly removed: string[] = []
  readonly reactions: { id: string; emoji: string }[] = []
  messages: ChatMessage[] = []
  readonly sequence: string[] = []
  disconnected = false

  constructor(address: string) {
    super()
    this.handshake = { address }
    this.on('state', (state: RoomView) => {
      this.states.push(structuredClone(state))
      this.sequence.push('state')
    })
    this.on('removed', (reason: string) => this.removed.push(reason))
    this.on('reaction', (event: { id: string; emoji: string }) => this.reactions.push(event))
    this.on('chat', (message: ChatMessage) => this.messages.push(message))
    this.on('chatHistory', (history: ChatMessage[]) => { this.messages = history })
  }

  get state(): RoomView {
    const state = this.states.at(-1)
    if (!state) throw new Error('Expected state')
    return state
  }

  disconnect(): void {
    this.disconnected = true
    this.emit('disconnect')
  }

  request(input: unknown): Reply | undefined {
    let result: Reply | undefined
    this.emit('command', input, (reply: Reply) => {
      this.sequence.push('ack')
      result = reply
    })
    return result
  }

  must(input: unknown): Reply & { ok: true } {
    const result = this.request(input)
    if (!result?.ok) throw new Error(result?.error ?? 'Expected acknowledgement')
    return result
  }
}

function harness({ dbPath = ':memory:', finishAfter = 2, bustDealer = false } = {}) {
  const io = new EventEmitter()
  const moves: { id: string; action: Action }[] = []
  const invite = vi.fn<() => string | null>(() => 'https://invite.example')
  const makeHand = vi.fn((start: HandStart) => {
    const order = start.players
    const dealer = order.findIndex(player => player.id === start.dealer)
    const sb = order.length === 2 ? dealer : (dealer + 1) % order.length
    const bb = (sb + 1) % order.length
    const privateCards: Card[] = ['As', 'Ts']
    const openingPot = bustDealer ? order[dealer].stack : start.smallBlind + start.bigBlind
    const players = order.map((player, index) => {
      const paid = bustDealer ? (index === dealer ? openingPot : 0) :
        (index === sb ? start.smallBlind : index === bb ? start.bigBlind : 0)
      return { ...player, stack: player.stack - paid, bet: paid, committed: paid,
        folded: false, allIn: player.stack === paid, action: '' }
    })
    const log: string[] = []
    let cursor = 0
    let finished = false
    const winner = players[bb]
    const nextActor = () => finished ? null : players[(bb + 1 + cursor) % players.length].id
    return {
      withdraw(id: string) {
        if (id === nextActor()) this.act(id, { type: 'fold' })
        else players.find(player => player.id === id)!.folded = true
      },
      act(id: string, action: Action) {
        if (id !== nextActor()) throw new Error('还没轮到你。')
        if (action.type === 'raise') throw new Error('测试中的加注不合法。')
        if (cursor === 0 && action.type === 'check') throw new Error('本轮需要跟注。')
        const player = players.find(candidate => candidate.id === id)!
        player.folded = action.type === 'fold'
        log.push(`${player.name} ${action.type}`)
        moves.push({ id, action })
        cursor++
        if (cursor >= finishAfter || (order.length === 2 && action.type === 'fold')) {
          finished = true
          winner.stack += openingPot
        }
      },
      view(viewer?: string) {
        const actor = nextActor()
        return {
          street: finished ? 'finished' as const : 'preflop' as const,
          board: [],
          players: players.map(player => ({ ...player, cards: player.id === viewer ? privateCards : [] })),
          dealer: start.dealer, sb: players[sb].id, bb: players[bb].id, actor,
          pot: openingPot,
          legal: actor && viewer === actor ? { call: cursor ? 0 : start.smallBlind, min: 40, max: 2_000, canRaise: true } : null,
          log: [...log],
          awards: finished ? [{ id: winner.id, amount: openingPot, reason: '获胜', best: [] }] : [],
        }
      },
    }
  })
  const stop = attachRoomHandlers(io as unknown as Server<ToServer, ToClient>, { inviteBase: invite, dbPath }, makeHand)
  stops.push(stop)
  return {
    makeHand, moves, stop, invite,
    connect(address = '127.0.0.1') {
      const peer = new Peer(address)
      io.emit('connection', peer)
      return peer
    },
  }
}

function create(peer: Peer, maxPlayers = settings.maxPlayers): Session {
  return peer.must({ type: 'create', name: ' 杰哥 ', password, settings: { ...settings, maxPlayers } }).session!
}

function enter(peer: Peer, session: Session, name: string, spectate = false): Session {
  return peer.must({ type: 'join', room: session.room, name, password, spectate }).session!
}

function act(peer: Peer, action: Action) {
  return { type: 'act', turnId: peer.state.turnId, action }
}

function databasePath(): string {
  const directory = mkdtempSync(join(tmpdir(), 'jiege-results-'))
  const path = join(directory, 'test.sqlite')
  files.push({ directory, path })
  return path
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  for (const { directory, path } of files.splice(0)) {
    rmSync(path, { force: true })
    rmdirSync(directory)
  }
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('validates untrusted input and acknowledges a private session before the room state', () => {
  const table = harness()
  const host = table.connect()
  const valid = { type: 'create', name: '杰哥', password, settings }
  for (const bad of [null, [], { ...valid, name: 'a\nb' }, { ...valid, name: '甲'.repeat(13) },
    { ...valid, password: 'abc' }, { ...valid, settings: { ...settings, seconds: 20 } },
    { ...valid, settings: { ...settings, maxPlayers: 10 } }, { ...valid, settings: { ...settings, smallBlind: 200 } },
    { ...valid, settings: { ...settings, maxPlayers: '3' } }, { ...valid, unknown: true }]) {
    expect(host.request(bad)).toMatchObject({ ok: false })
  }
  host.emit('command', valid)
  expect(host.states).toHaveLength(0)

  const session = create(host, 2)
  expect(session.room).toMatch(/^\d{6}$/)
  expect(session.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(host.sequence.slice(-2)).toEqual(['ack', 'state'])
  expect(host.state).toMatchObject({ room: session.room, host: host.state.me, hand: null, handNo: 0,
    members: [{ name: '杰哥', seat: 0, stack: settings.buyIn, totalBuyIn: settings.buyIn, online: true }],
    inviteBase: 'https://invite.example' })
  expect(JSON.stringify(host.state)).not.toContain(session.token)
  expect(JSON.stringify(host.state)).not.toContain(password)

  const guest = table.connect()
  const join = { type: 'join', room: session.room, name: '来宾', password, spectate: false }
  expect(guest.request({ ...join, room: '123x56' })).toMatchObject({ ok: false })
  expect(guest.request({ ...join, password: 'secret wrong' })).toMatchObject({ ok: false })
  expect(guest.request({ ...join, name: ' 杰哥 ' })).toMatchObject({ ok: false })
  expect(guest.request({ type: 'resume', ...session, token: 'A'.repeat(43) })).toMatchObject({ ok: false })
  expect(guest.states).toHaveLength(0)
  table.invite.mockReturnValue(null)
  expect(guest.must(join).session?.token).not.toBe(session.token)
  expect(guest.state.inviteBase).toBeNull()
})

it('sends only the viewer’s hole cards and legal actions and seats new players for the next hand', () => {
  const { connect, makeHand, moves } = harness()
  const host = connect()
  const session = create(host, 4)
  const guest = connect()
  enter(guest, session, '牌友')
  const watcher = connect()
  enter(watcher, session, '观众', true)
  expect(watcher.request({ type: 'start' })).toMatchObject({ ok: false })
  host.must({ type: 'start' })
  expect(host.state.hand?.sb).toBe(host.state.me)
  expect(host.state.hand?.bb).toBe(guest.state.me)
  for (const peer of [host, guest, watcher]) {
    for (const player of peer.state.hand!.players) {
      expect(player.cards).toEqual(player.id === peer.state.me ? ['As', 'Ts'] : [])
    }
    expect(peer.state.hand!.legal !== null).toBe(peer.state.me === host.state.me)
  }
  expect(host.state.members.find(member => member.id === host.state.me)?.stack).toBe(settings.buyIn - settings.smallBlind)
  const late = connect()
  enter(late, session, '迟到的牌友')
  watcher.must({ type: 'sit' })
  expect(late.state.hand!.players).toHaveLength(2)
  expect(watcher.state.hand!.players.every(player => player.cards.length === 0)).toBe(true)
  expect(watcher.request(act(watcher, { type: 'call' }))).toMatchObject({ ok: false })
  expect(watcher.request({ type: 'rebuy', playerId: watcher.state.me })).toMatchObject({ ok: false })
  expect(host.request({ type: 'remove', playerId: watcher.state.me })).toMatchObject({ ok: false })

  const turn = host.state.turnId
  expect(host.request(act(host, { type: 'raise', to: Infinity }))).toMatchObject({ ok: false })
  expect(host.request(act(host, { type: 'raise', to: 2 ** 53 }))).toMatchObject({ ok: false })
  expect(host.request(act(host, { type: 'raise', to: 40 }))).toMatchObject({ ok: false, error: '测试中的加注不合法。' })
  expect(host.state.turnId).toBe(turn)
  const call = act(host, { type: 'call' })
  host.must(call)
  expect(host.request(call)).toMatchObject({ ok: false })
  expect(moves).toHaveLength(1)
  guest.must(act(guest, { type: 'check' }))
  expect(host.state.hand?.street).toBe('finished')
  expect(host.state.deadline).toBeNull()
  for (const peer of [late, watcher]) {
    const playerId = peer.state.me
    expect(host.state.members.find(m => m.id === playerId)).toMatchObject({ stack: 0, totalBuyIn: 0 })
    expect(peer.request({ type: 'rebuy', playerId })).toMatchObject({ ok: false })
    host.must({ type: 'rebuy', playerId })
  }
  host.must({ type: 'start' })
  expect(makeHand.mock.lastCall?.[0].players.map(player => player.seat)).toEqual([0, 1, 2, 3])
  expect(host.state.hand?.dealer).toBe(guest.state.me)
})

it('keeps the host across live replacement, disconnect and resume during a hand', () => {
  const { connect } = harness()
  const host = connect()
  const session = create(host, 2)
  const guest = connect()
  enter(guest, session, '客人')
  host.must({ type: 'start' })
  const before = host.state
  const replacement = connect()
  expect(replacement.must({ type: 'resume', ...session }).session).toEqual(session)
  expect(replacement.state).toMatchObject({ me: before.me, turnId: before.turnId, deadline: before.deadline, hand: before.hand })
  expect(host.disconnected).toBe(true)
  expect(host.removed).toHaveLength(1)
  expect(host.request(act(host, { type: 'fold' }))).toBeUndefined()
  expect(guest.state.host).toBe(before.me)

  replacement.disconnect()
  expect(guest.state).toMatchObject({ host: before.me, turnId: before.turnId })
  expect(guest.state.members.find(member => member.id === before.me)).toMatchObject({ online: false, seat: 0 })
  const recovered = connect()
  recovered.must({ type: 'resume', ...session })
  expect(recovered.state.me).toBe(before.me)
  expect(recovered.state.host).toBe(before.me)
  recovered.must({ type: 'leave' })
  expect(guest.state.host).toBe(guest.state.me)
  expect(guest.state.hand?.street).toBe('finished')
  expect(guest.state.members.map(member => member.id)).toEqual([guest.state.me])
  expect(connect().request({ type: 'resume', ...session })).toMatchObject({ ok: false })
})

it('preserves an offline creator when new people arrive, then hands over only on leave', () => {
  vi.useFakeTimers()
  const { connect } = harness()
  const owner = connect()
  const session = create(owner)
  const id = owner.state.me
  owner.disconnect()
  vi.advanceTimersByTime(90_000)
  const spectator = connect()
  enter(spectator, session, '围观', true)
  const guest = connect()
  enter(guest, session, '迟到')
  vi.advanceTimersByTime(35 * 60_000)
  expect(guest.state.host).toBe(id)
  expect(spectator.state.host).toBe(id)
  for (const peer of [guest, spectator]) {
    for (const type of ['rebuy', 'remove']) {
      expect(peer.request({ type, playerId: id })).toMatchObject({ ok: false, error: /只有房主/ })
    }
    expect(peer.request({ type: 'start' })).toMatchObject({ ok: false, error: /只有房主/ })
  }
  const back = connect()
  back.must({ type: 'resume', ...session })
  expect(back.state).toMatchObject({ me: id, host: id })
  back.must({ type: 'rebuy', playerId: guest.state.me })
  back.must({ type: 'leave' })
  expect(spectator.state.host).toBe(guest.state.me)
})

it('delivers bounded, server-attributed chat to members only, independently of hand state', () => {
  vi.useFakeTimers()
  const { connect } = harness()
  const host = connect(), other = connect(), guest = connect(), watcher = connect()
  const session = create(host)
  create(other)
  const chat = { type: 'chat', text: '  你好 🥳  ' }
  expect(guest.request(chat)).toMatchObject({ ok: false })
  host.must(chat)
  const seat = enter(guest, session, '小猫')
  enter(watcher, session, '小狗', true)
  expect(guest.messages).toEqual([])
  host.must({ type: 'start' })
  const before = host.state
  for (const invalid of ['', '  ', '\u200b', 'a\nb', 'a\u202eb', '🂡'.repeat(chatLength + 1)]) {
    expect(guest.request({ type: 'chat', text: invalid })).toMatchObject({ ok: false })
  }
  expect(guest.request({ ...chat, from: before.me })).toMatchObject({ ok: false })
  for (let i = 0; i < 4; i++) guest.must(chat)
  expect(guest.request(chat)).toMatchObject({ ok: false, error: /太快/ })
  expect(host.state).toBe(before)
  expect(host.state).not.toHaveProperty('chat')
  expect(watcher.messages).toHaveLength(4)
  expect(watcher.messages[0]).toEqual({
    id: 2, name: '小猫', from: guest.state.me, seat: 1, text: '你好 🥳', time: Date.now(),
  })
  guest.disconnect()
  watcher.must({ type: 'chat', text: '🂡'.repeat(chatLength) })
  const back = connect()
  back.must({ type: 'resume', ...seat })
  expect(back.request(chat)).toMatchObject({ ok: false, error: /太快/ })
  expect(back.messages.map(m => m.id)).toEqual([2, 3, 4, 5, 6])
  expect(back.messages.at(-1)?.seat).toBeNull()
  back.disconnect()
  for (let i = 0; i <= chatLimit; i++) {
    vi.advanceTimersByTime(1200)
    watcher.must({ type: 'chat', text: String(i) })
  }
  const again = connect()
  again.must({ type: 'resume', ...seat })
  expect(again.messages).toEqual(watcher.messages.slice(-chatLimit))
  expect(other.messages).toEqual([])
  again.must({ type: 'leave' })
  expect(again.request(chat)).toMatchObject({ ok: false })
  host.must(chat)
  expect(again.messages).toHaveLength(chatLimit)
})

it('reserves a withdrawn seat during a hand and folds immediately without resetting the clock', () => {
  const { connect, moves } = harness({ finishAfter: 1 })
  const host = connect()
  const session = create(host)
  const guest = connect()
  enter(guest, session, '客人')
  const other = connect()
  enter(other, session, '牌友')
  host.must({ type: 'start' })
  const withdrawn = guest.state.me
  const { deadline, turnId } = host.state
  guest.must({ type: 'leave' })
  expect(moves).toHaveLength(0)
  expect(host.state.hand!.players.find(player => player.id === withdrawn)?.folded).toBe(true)
  expect(host.state).toMatchObject({ deadline, turnId })
  const late = connect()
  expect(late.request({ type: 'join', room: session.room, name: '迟到', password, spectate: false })).toMatchObject({ ok: false })
  enter(late, session, '迟到', true)
  expect(late.request({ type: 'sit' })).toMatchObject({ ok: false })
  host.must(act(host, { type: 'call' }))
  expect(late.state.hand?.street).toBe('finished')
  late.must({ type: 'sit' })
  expect(late.state.members.find(member => member.id === late.state.me)?.seat).toBe(1)
})

it('enforces the server deadline, folds when owing chips and checks for an offline player otherwise', () => {
  vi.useFakeTimers()
  const { connect, moves, stop } = harness()
  const host = connect()
  const session = create(host)
  const guest = connect()
  enter(guest, session, '客人')
  enter(connect(), session, '牌友')
  host.must({ type: 'start' })
  const before = host.state
  expect(before.deadline).toBe(before.serverTime + 15_000)
  vi.setSystemTime(before.deadline!)
  expect(host.request(act(host, { type: 'call' }))).toMatchObject({ ok: false, error: '本轮行动已超时。' })
  expect(moves).toEqual([{ id: before.me, action: { type: 'fold' } }])
  expect(host.state.hand?.actor).toBe(guest.state.me)
  const deadline = host.state.deadline
  guest.disconnect()
  expect(host.state.deadline).toBe(deadline)
  vi.advanceTimersByTime(15_000)
  expect(moves.at(-1)).toEqual({ id: guest.state.me, action: { type: 'check' } })
  expect(host.state.hand?.street).toBe('finished')
  host.must({ type: 'start' })
  expect(vi.getTimerCount()).toBe(2)
  stop()
  stop()
  expect(vi.getTimerCount()).toBe(0)
  expect(host.request({ type: 'leave' })).toBeUndefined()
})

it('keeps settled balances, requires a rebuy for a busted player and revokes removed members', () => {
  const { connect, makeHand } = harness({ finishAfter: 1, bustDealer: true })
  const host = connect()
  const session = create(host, 2)
  const guest = connect()
  const guestSession = enter(guest, session, '客人')
  const watcher = connect()
  enter(watcher, session, '观众', true)
  host.must({ type: 'start' })
  host.must(act(host, { type: 'call' }))
  const playerId = host.state.me
  expect(host.state.members.find(member => member.id === playerId)).toMatchObject({ stack: 0, totalBuyIn: settings.buyIn })
  expect(host.request({ type: 'start' })).toMatchObject({ ok: false })
  expect(guest.request({ type: 'rebuy', playerId })).toMatchObject({ ok: false })
  expect(host.request({ type: 'rebuy', playerId: watcher.state.me })).toMatchObject({ ok: false })
  host.must({ type: 'rebuy', playerId })
  expect(host.state.members.find(member => member.id === playerId)).toMatchObject({ stack: settings.buyIn, totalBuyIn: 2 * settings.buyIn })
  host.must({ type: 'start' })
  expect(makeHand.mock.lastCall?.[0].players.map(player => player.stack)).toEqual([settings.buyIn, 2 * settings.buyIn])
  expect(host.state.hand?.dealer).toBe(guest.state.me)
  guest.must(act(guest, { type: 'call' }))
  host.must({ type: 'remove', playerId: guest.state.me })
  expect(guest.removed).toHaveLength(1)
  expect(guest.request({ type: 'resume', ...guestSession })).toMatchObject({ ok: false })
  host.must({ type: 'leave' })
  expect(watcher.state.host).toBe(watcher.state.me)
})

it('preserves the loss of a busted player even if they rejoin with the same or a new name', () => {
  const { connect } = harness({ finishAfter: 1, bustDealer: true })
  const owner = connect()
  const session = create(owner, 2)
  const winner = connect()
  enter(winner, session, '客人')
  owner.must({ type: 'start' })
  owner.must(act(owner, { type: 'call' }))
  const playerId = owner.state.me
  owner.must({ type: 'leave' })
  expect(winner.state.departed).toEqual([{ id: playerId, name: '杰哥', totalBuyIn: 2000, stack: 0 }])
  for (const name of ['杰哥', '换个昵称']) {
    enter(owner, session, name)
    expect(owner.state.members.find(m => m.id === owner.state.me)).toMatchObject({ stack: 0, totalBuyIn: 0 })
    expect(owner.request({ type: 'rebuy', playerId: owner.state.me })).toMatchObject({ ok: false })
    expect(winner.request({ type: 'start' })).toMatchObject({ ok: false })
    owner.must({ type: 'leave' })
  }
  enter(owner, session, '杰哥', true)
  owner.must({ type: 'sit' })
  expect(owner.state.members.find(m => m.id === owner.state.me)?.stack).toBe(0)
  winner.must({ type: 'rebuy', playerId: owner.state.me })
  expect(winner.state.departed).toHaveLength(1)
  expect([...winner.state.members, ...winner.state.departed].reduce((sum,m)=>sum+m.stack-m.totalBuyIn, 0)).toBe(0)
})

it('bounds departure history and carries older chips into a single balanced total', () => {
  vi.useFakeTimers()
  const { connect } = harness({ finishAfter: 1 })
  const host = connect()
  const session = create(host, 2)
  const guest = connect()
  enter(guest, session, '首位牌友')
  host.must({ type: 'start' })
  host.must(act(host, { type: 'fold' }))
  host.must({ type: 'remove', playerId: guest.state.me })
  for (let i = 0; i < 52; i++) {
    vi.advanceTimersByTime(500)
    enter(guest, session, '新座位' + i)
    host.must({ type: 'rebuy', playerId: guest.state.me })
    guest.must({ type: 'leave' })
  }
  expect(host.state.departed).toHaveLength(50)
  expect(host.state.departed.at(-1)).toMatchObject({ id: '', stack: 8010, totalBuyIn: 8000 })
  const rows = [...host.state.members, ...host.state.departed]
  expect(rows.reduce((sum, row) => sum + row.stack - row.totalBuyIn, 0)).toBe(0)
  expect(rows.reduce((sum, row) => sum + row.totalBuyIn, 0)).toBe(54 * settings.buyIn)
})

it('stores one public chip result per hand and opens old records without restoring live seats', () => {
  const dbPath = databasePath()
  const table = harness({ dbPath, finishAfter: 1 })
  const host = table.connect()
  const session = create(host, 2)
  enter(table.connect(), session, '客人')
  host.must({ type: 'start' })
  const command = act(host, { type: 'fold' })
  host.must(command)
  expect(host.request(command)).toMatchObject({ ok: false })
  expect(host.state.history).toMatchObject([{ handNo: 1, log: ['杰哥 fold'] }])
  expect(JSON.stringify(host.state.history)).not.toContain('As')
  table.stop()

  const read = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const result = read.prepare('SELECT room, hand_no, pot, players_json FROM hand_results').all()
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({ room: session.room, hand_no: 1, pot: 30 })
    const players = JSON.parse(result[0].players_json as string)
    expect(players).toEqual([
      { id: host.state.me, name: '杰哥', seat: 0, startingStack: 2000, stack: 1990, awarded: 0 },
      { id: expect.any(String), name: '客人', seat: 1, startingStack: 2000, stack: 2010, awarded: 30 },
    ])
    for (const secret of [session.token, password, 'As', 'Ts']) expect(JSON.stringify(result)).not.toContain(secret)
  } finally {
    read.close()
  }
  const restarted = harness({ dbPath })
  expect(restarted.connect().request({ type: 'resume', ...session })).toMatchObject({ ok: false })
})

it('keeps a settled hand and retries a temporarily locked result without duplicating chips or history', () => {
  const dbPath = databasePath()
  const { connect } = harness({ dbPath, finishAfter: 1 })
  const host = connect()
  const session = create(host, 2)
  enter(connect(), session, '客人')
  host.must({ type: 'start' })
  const lock = new DatabaseSync(dbPath)
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    lock.exec('BEGIN EXCLUSIVE')
    host.must(act(host, { type: 'fold' }))
    expect(host.state.history).toHaveLength(1)
    expect(host.state.hand?.street).toBe('finished')
    expect(host.request({ type: 'start' })).toMatchObject({ ok: false })
    lock.exec('ROLLBACK')
    expect(report).toHaveBeenCalledTimes(1)
    host.must({ type: 'start' })
    expect(host.state.history).toHaveLength(1)
    expect(lock.prepare('SELECT count(*) AS count FROM hand_results').get()).toEqual({ count: 1 })
  } finally {
    lock.close()
  }
})

it('restores a valid seat even when the shared network entry limit is exhausted', () => {
  vi.useFakeTimers()
  const { connect } = harness()
  const host = connect()
  const session = create(host)
  host.disconnect()
  const resume = { type: 'resume', ...session }
  for (let i = 0; i < 59; i++) {
    const peer = connect()
    const result = peer.request({ ...resume, token: 'X'.repeat(43) })
    expect(result).toEqual({ ok: false, error: '会话已失效，请重新加入房间。', invalidSession: true })
    peer.disconnect()
  }
  const guest = connect()
  expect(guest.request({ ...resume, token: 'X'.repeat(43) })).toMatchObject({ ok: false, retryable: true })
  expect(guest.must(resume).session).toEqual(session)
  expect(guest.state.me).toBe(host.state.me)
})

it('limits authentication across connections and allows only the shared reactions at a bounded rate', () => {
  vi.useFakeTimers()
  const { connect } = harness()
  const host = connect('host')
  const session = create(host)
  const view = { type: 'join', room: session.room, name: '观众', password, spectate: true }
  for (let i = 0; i < 60; i++) {
    const peer = connect('shared-source')
    expect(peer.request({ ...view, password: 'bad password' })).toMatchObject({ ok: false })
    peer.disconnect()
  }
  const watcher = connect('shared-source')
  expect(watcher.request(view)).toMatchObject({ ok: false, error: '入房请求过多，请稍后重试。' })
  vi.advanceTimersByTime(500)
  watcher.must(view)
  expect(watcher.request({ type: 'react', emoji: '<script>' })).toMatchObject({ ok: false })
  for (const emoji of reactions.slice(0, 4)) watcher.must({ type: 'react', emoji })
  expect(host.reactions).toEqual(reactions.slice(0, 4).map(emoji => ({ id: watcher.state.me, emoji })))
  expect(watcher.request({ type: 'react', emoji: reactions[4] })).toMatchObject({ ok: false })
  vi.advanceTimersByTime(1000)
  watcher.must({ type: 'react', emoji: reactions[4] })
  expect(host.reactions).toHaveLength(5)
  expect(connect().reactions).toHaveLength(0)
})

it('bounds spectator and room counts and expires fully offline rooms', () => {
  vi.useFakeTimers()
  const { connect } = harness()
  const owner = connect()
  const first = create(owner)
  const spectators = Array.from({ length: 24 }, (_, index) => {
    const peer = connect()
    enter(peer, first, `观众${index}`, true)
    return peer
  })
  const overflow = connect()
  expect(overflow.request({ type: 'join', room: first.room, name: '新观众', password, spectate: true })).toMatchObject({ ok: false })
  enter(overflow, first, '新牌友')
  overflow.disconnect()
  owner.disconnect()
  for (const peer of spectators) peer.disconnect()
  for (let index = 1; index < 128; index++) create(connect(`owner-${index}`))
  const extra = connect('new-owner')
  const command = { type: 'create', name: '新房主', password, settings }
  expect(extra.request(command)).toMatchObject({ ok: false })
  vi.advanceTimersByTime(30 * 60_000)
  expect(connect().request({ type: 'resume', ...first })).toMatchObject({ ok: false })
  expect(extra.must(command).session).toBeDefined()
})
