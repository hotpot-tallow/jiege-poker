import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import type { Server, Socket } from 'socket.io'
import type { Action, Entrant, Hand, HandStart, HandView } from '../shared/game.js'
import { chatLimit, type ChatMessage, type Command, type Member, type Reply, type RoomView, type Session, type Settings, type ToClient, type ToServer } from '../shared/protocol.js'
import { commandSchema } from './commands.js'
import { openResults, type HandResult } from './results.js'

export interface RoomOptions {
  inviteBase: () => string | null
  dbPath: string
}

const MAX_ROOMS = 128
const MAX_SPECTATORS = 24
const MAX_CONNECTIONS = 1024
const MAX_AUTH_SOURCES = 1024
const HISTORY_LIMIT = 20
const DEPARTURE_LIMIT = 50
const LOG_LIMIT = 80
const ROOM_IDLE_MS = 30 * 60_000
const AUTH_IDLE_MS = 5 * 60_000
const SWEEP_MS = 30_000

type RoomSocket = Socket<ToServer, ToClient>

interface RoomMember extends Omit<Member, 'online'> {
  socket: RoomSocket | null
  tokenHash: Buffer
  chatSince: number
  chatRate: Bucket
}

interface TableHand {
  engine: Hand
  publicView: HandView
  startingStacks: Map<string, number>
}

interface Turn {
  id: string
  deadline: number
  timer: NodeJS.Timeout
}

interface Room {
  code: string
  instance: string
  passwordProof: Buffer
  settings: Settings
  members: Map<string, RoomMember>
  departed: RoomView['departed']
  host: string
  offlineSince: number | null
  lastDealerSeat: number
  handNo: number
  hand: TableHand | null
  turn: Turn | null
  history: RoomView['history']
  chat: ChatMessage[]
  pendingResult: HandResult | null
}

interface Bucket {
  tokens: number
  updatedAt: number
}

interface Connection {
  socket: RoomSocket
  membership: { room: Room; member: RoomMember } | null
  commands: Bucket
  reactions: Bucket
  detach: () => void
}

class CommandError extends Error {}
class InvalidSession extends CommandError {}
class EntryBusy extends CommandError {
  constructor() { super('入房请求过多，请稍后重试。') }
}

function useToken(bucket: Bucket, capacity: number, refillMs: number, now: number): boolean {
  bucket.tokens = Math.min(capacity, bucket.tokens + Math.max(0, now - bucket.updatedAt) / refillMs)
  bucket.updatedAt = now
  if (bucket.tokens < 1) return false
  bucket.tokens -= 1
  return true
}

function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest()
}

function activeHand(room: Room): TableHand | null {
  const hand = room.hand
  return hand && hand.publicView.street !== 'finished' ? hand : null
}

function availableSeat(room: Room): number | null {
  const taken = new Set([...room.members.values()].map(member => member.seat))
  // A player who leaves keeps their place in the hand until its settlement.
  const hand = activeHand(room)
  if (hand) {
    for (const player of hand.publicView.players) taken.add(player.seat)
  }
  for (let seat = 0; seat < room.settings.maxPlayers; seat++) {
    if (!taken.has(seat)) return seat
  }
  return null
}

function addBuyIn(room: Room, member: RoomMember): void {
  const buyIn = room.settings.buyIn
  let balance = 0
  for (const seated of room.members.values()) balance += seated.stack
  const hand = activeHand(room)
  if (hand) {
    for (const [id, stack] of hand.startingStacks) {
      if (!room.members.has(id)) balance += stack
    }
  }
  if (!Number.isSafeInteger(balance + buyIn) || !Number.isSafeInteger(member.totalBuyIn + buyIn)) {
    throw new CommandError('房间筹码已达上限。')
  }
  member.stack += buyIn
  member.totalBuyIn += buyIn
}

function updatePresence(room: Room): void {
  const members = [...room.members.values()]
  const online = members.filter(member => member.socket !== null)
  room.offlineSince = online.length ? null : room.offlineSince ?? Date.now()

  // A dropped connection keeps its membership, including the host role.
  // Only a vacant role (creation or explicit departure) needs a successor.
  if (room.members.has(room.host)) return
  room.host = (online.find(member => member.seat !== null) ?? online[0])?.id ?? ''
}

export function attachRoomHandlers(
  io: Server<ToServer, ToClient>,
  options: RoomOptions,
  makeHand: (start: HandStart) => Hand,
): () => void {
  const passwordKey = randomBytes(32)
  const results = openResults(options.dbPath)
  const rooms = new Map<string, Room>()
  const connections = new Map<RoomSocket, Connection>()
  const authSources = new Map<string, Bucket>()
  let disposed = false

  function passwordProof(code: string, password: string): Buffer {
    return createHmac('sha256', passwordKey).update(code).update(password).digest()
  }

  function allowEntry(socket: RoomSocket): void {
    const source = socket.data?.entrySource ?? socket.handshake.address
    const now = Date.now()
    let bucket = authSources.get(source)
    if (!bucket) {
      if (authSources.size >= MAX_AUTH_SOURCES) throw new EntryBusy()
      bucket = { tokens: 60, updatedAt: now }
      authSources.set(source, bucket)
    }
    if (!useToken(bucket, 60, 500, now)) throw new EntryBusy()
  }

  function clearTurn(room: Room): void {
    if (room.turn) clearTimeout(room.turn.timer)
    room.turn = null
  }

  function flushResult(room: Room, reportFailure = false): boolean {
    if (!room.pendingResult) return true
    try {
      results.save(room.pendingResult)
      room.pendingResult = null
      return true
    } catch {
      if (reportFailure) console.error('无法保存牌局战绩。')
      return false
    }
  }

  function pruneRoom(room: Room, now: number): void {
    if (room.pendingResult || activeHand(room)) return
    if (!room.members.size || (room.offlineSince !== null && now - room.offlineSince >= ROOM_IDLE_MS)) {
      rooms.delete(room.code)
    }
  }

  function buildState(room: Room) {
    const hand = room.hand
    const liveStacks = new Map<string, number>()
    if (hand && hand.publicView.street !== 'finished') {
      for (const player of hand.publicView.players) liveStacks.set(player.id, player.stack)
    }
    const members: Member[] = [...room.members.values()].map(member => ({
      id: member.id,
      name: member.name,
      seat: member.seat,
      stack: liveStacks.get(member.id) ?? member.stack,
      totalBuyIn: member.totalBuyIn,
      online: member.socket !== null,
    }))
    return {
      hand,
      state: {
        room: room.code,
        host: room.host,
        settings: room.settings,
        members,
        departed: room.departed,
        handNo: room.handNo,
        turnId: room.turn?.id ?? '',
        deadline: room.turn?.deadline ?? null,
        serverTime: Date.now(),
        inviteBase: options.inviteBase(),
        history: room.history,
      },
    }
  }

  function sendMemberState(room: Room, member: RoomMember, built = buildState(room)): void {
    if (!member.socket) return
    const { hand, state } = built
    const view = hand?.startingStacks.has(member.id) ? hand.engine.view(member.id) : hand?.publicView
    member.socket.emit('state', {
      ...state, me: member.id, hand: view && hand ? { ...view, log: hand.publicView.log } : null,
    })
  }

  function broadcast(room: Room): void {
    const built = buildState(room)
    for (const member of room.members.values()) {
      sendMemberState(room, member, built)
    }
  }

  function settle(room: Room, hand: TableHand): void {
    const view = hand.publicView
    const awards = new Map<string, number>()
    for (const award of view.awards) awards.set(award.id, (awards.get(award.id) ?? 0) + award.amount)
    const players = view.players.map(player => {
      const balance = room.members.get(player.id) ?? room.departed.find(row => row.id === player.id)
      if (balance) balance.stack = player.stack
      return {
        id: player.id,
        name: player.name,
        seat: player.seat,
        startingStack: hand.startingStacks.get(player.id)!,
        stack: player.stack,
        awarded: awards.get(player.id) ?? 0,
      }
    })
    const winners = players.filter(player => player.awarded > 0)
      .map(player => `${player.name} 获得 ${player.awarded}`)
    const summary = [`底池 ${view.pot}`, ...winners].join('，')
    room.history.unshift({ handNo: room.handNo, summary, log: view.log })
    room.history.length = Math.min(room.history.length, HISTORY_LIMIT)
    room.pendingResult = {
      roomInstance: room.instance, room: room.code, handNo: room.handNo, finishedAt: Date.now(),
      pot: view.pot, players,
    }
    flushResult(room, true)
  }

  function advance(room: Room, hand: TableHand, view = hand.engine.view()): void {
    const sameTurn = room.turn && view.actor && view.actor === hand.publicView.actor &&
      view.street === hand.publicView.street
    hand.publicView = { ...view, log: view.log.slice(-LOG_LIMIT) }
    // Another player's withdrawal must not extend the current player's clock.
    if (sameTurn) return
    clearTurn(room)
    if (view.street === 'finished') {
      settle(room, hand)
    } else if (view.actor) {
      const id = randomUUID()
      const duration = room.settings.seconds * 1000
      const deadline = Date.now() + duration
      const timer = setTimeout(() => expireTurn(room, id), duration).unref()
      room.turn = { id, deadline, timer }
    }
  }

  function expireTurn(room: Room, turnId: string): void {
    const hand = room.hand
    const actor = hand?.publicView.actor
    if (disposed || room.turn?.id !== turnId || !hand || !actor) return
    const action = hand.engine.view(actor).legal?.call === 0 ? 'check' : 'fold'
    hand.engine.act(actor, { type: action })
    advance(room, hand)
    broadcast(room)
  }

  function bind(connection: Connection, room: Room, member: RoomMember): void {
    const previous = member.socket
    member.socket = connection.socket
    connection.membership = { room, member }
    if (previous && previous !== connection.socket) {
      const old = connections.get(previous)
      if (old) old.membership = null
      previous.emit('removed', '另一连接已恢复此座位。')
      previous.disconnect(true)
    }
    updatePresence(room)
  }

  function newMember(connection: Connection, room: Room, name: string, seat: number | null): Session {
    const token = randomBytes(32).toString('base64url')
    const member: RoomMember = {
      id: randomUUID(), name, seat, stack: 0, totalBuyIn: 0, socket: null, tokenHash: hashToken(token),
      chatSince: room.chat.at(-1)?.id ?? 0, chatRate: { tokens: 4, updatedAt: Date.now() },
    }
    // Once play has started, all first and repeat buy-ins require the host.
    // Leaving and re-entering under another nickname cannot mint more chips.
    if (seat !== null && !room.handNo) addBuyIn(room, member)
    room.members.set(member.id, member)
    bind(connection, room, member)
    return { room: room.code, token }
  }

  function enter(connection: Connection, command: Extract<Command, { type: 'create' | 'join' | 'resume' }>) {
    if (command.type === 'resume') {
      const room = rooms.get(command.room)
      const tokenHash = hashToken(command.token)
      const member = room && [...room.members.values()].find(entry => timingSafeEqual(entry.tokenHash, tokenHash))
      // The per-connection command limit still applies. A valid credential
      // must work even if a shared network has exhausted its entry quota.
      if (!room || !member) {
        allowEntry(connection.socket)
        throw new InvalidSession('会话已失效，请重新加入房间。')
      }
      if (connection.membership && connection.membership.member !== member) {
        throw new CommandError('请先离开当前房间。')
      }
      bind(connection, room, member)
      return { room, session: { room: room.code, token: command.token } }
    }

    if (connection.membership) throw new CommandError('请先离开当前房间。')
    allowEntry(connection.socket)
    if (command.type === 'create') {
      if (rooms.size >= MAX_ROOMS) throw new CommandError('房间数已达上限，请稍后重试。')
      let code: string
      do {
        code = String(randomInt(1_000_000)).padStart(6, '0')
      } while (rooms.has(code))
      const room: Room = {
        code, instance: randomUUID(), settings: command.settings,
        passwordProof: passwordProof(code, command.password),
        members: new Map(), departed: [], host: '', offlineSince: null, lastDealerSeat: -1,
        handNo: 0, hand: null, turn: null, history: [], chat: [], pendingResult: null,
      }
      const session = newMember(connection, room, command.name, 0)
      rooms.set(code, room)
      return { room, session }
    }

    const room = rooms.get(command.room)
    if (!room || !timingSafeEqual(room.passwordProof, passwordProof(command.room, command.password))) {
      throw new CommandError('房间号或口令有误。')
    }
    if ([...room.members.values()].some(member => member.name === command.name) ||
      activeHand(room)?.publicView.players.some(player => player.name === command.name)) {
      throw new CommandError('昵称已被占用。')
    }
    const seat = command.spectate ? null : availableSeat(room)
    if (!command.spectate && seat === null) throw new CommandError('座位已满，可以选择观战。')
    if (command.spectate && [...room.members.values()].filter(member => member.seat === null).length >= MAX_SPECTATORS) {
      throw new CommandError('观战人数已达上限。')
    }
    return { room, session: newMember(connection, room, command.name, seat) }
  }

  function removeMember(room: Room, member: RoomMember): void {
    const connection = member.socket && connections.get(member.socket)
    if (connection) connection.membership = null
    member.socket = null
    room.members.delete(member.id)
    if (room.handNo && member.totalBuyIn) {
      // Keep only public balances. A pending hand updates this row on settlement.
      const { id, name, stack, totalBuyIn } = member
      room.departed.unshift({ id, name, stack, totalBuyIn })
      // At most nine balances can still be in play. Fold old rows into the
      // last row to bound snapshots without losing any chips from the ledger.
      if (room.departed.length > DEPARTURE_LIMIT) {
        const last = room.departed.pop()!
        const prior = room.departed.pop()!
        room.departed.push({
          id: '', name: '更早离桌合计', stack: last.stack + prior.stack,
          totalBuyIn: last.totalBuyIn + prior.totalBuyIn,
        })
      }
    }
    updatePresence(room)
    const hand = activeHand(room)
    if (hand?.startingStacks.has(member.id)) {
      hand.engine.withdraw(member.id)
      advance(room, hand)
    }
    pruneRoom(room, Date.now())
  }

  function start(room: Room): void {
    const players: Entrant[] = []
    for (const { id, name, seat, stack, socket } of room.members.values()) {
      if (socket && seat !== null && stack > 0) players.push({ id, name, seat, stack })
    }
    if (players.length < 2) throw new CommandError('至少需要两名在线且有筹码的入座玩家。')
    if (!flushResult(room)) throw new CommandError('上一手战绩暂未保存，请稍后再开局。')
    players.sort((a, b) => a.seat - b.seat)
    // In heads-up play the button posts the small blind. Put the previous
    // big blind on the button if still playing, even after others leave.
    const oldBigBlind = players.length === 2
      ? players.find(player => player.id === room.hand?.publicView.bb)
      : undefined
    const dealer = oldBigBlind ?? players.find(player => player.seat > room.lastDealerSeat) ?? players[0]
    const startingStacks = new Map(players.map(player => [player.id, player.stack]))
    const smallBlind = room.settings.smallBlind
    const engine = makeHand({ players, dealer: dealer.id, smallBlind, bigBlind: 2 * smallBlind })
    const hand = { engine, startingStacks, publicView: engine.view() }
    room.lastDealerSeat = dealer.seat
    room.handNo++
    room.hand = hand
    advance(room, hand, hand.publicView)
  }

  function play(room: Room, member: RoomMember, turnId: string, action: Action): void {
    const hand = room.hand
    const turn = room.turn
    if (!hand || !turn || turn.id !== turnId) throw new CommandError('这一轮行动已结束。')
    if (Date.now() >= turn.deadline) {
      expireTurn(room, turnId)
      throw new CommandError('本轮行动已超时。')
    }
    if (hand.publicView.actor !== member.id) throw new CommandError('还没轮到你行动。')
    try {
      hand.engine.act(member.id, action)
    } catch (error) {
      throw new CommandError(error instanceof Error ? error.message : '无法执行该行动。')
    }
    advance(room, hand)
  }

  function dispatch(connection: Connection, command: Command): { room?: Room; session?: Session } {
    if (command.type === 'create' || command.type === 'join' || command.type === 'resume') {
      return enter(connection, command)
    }
    const membership = connection.membership
    if (!membership) throw new CommandError('请先加入房间。')
    const { room, member } = membership
    if (command.type === 'start' || command.type === 'rebuy' || command.type === 'remove') {
      if (room.host !== member.id) throw new CommandError('只有房主可以执行此操作。')
      if (activeHand(room)) throw new CommandError('请等本手结束后再操作。')
    }
    switch (command.type) {
      case 'leave':
        removeMember(room, member)
        break
      case 'sit': {
        if (member.seat !== null) throw new CommandError('你已入座。')
        const seat = availableSeat(room)
        if (seat === null) throw new CommandError('座位已满。')
        if (!room.handNo) addBuyIn(room, member)
        member.seat = seat
        break
      }
      case 'start':
        start(room)
        break
      case 'act':
        play(room, member, command.turnId, command.action)
        break
      case 'rebuy': {
        const target = room.members.get(command.playerId)
        if (!target || target.seat === null) throw new CommandError('只有入座玩家可以补码。')
        addBuyIn(room, target)
        break
      }
      case 'remove': {
        const target = room.members.get(command.playerId)
        if (!target) throw new CommandError('找不到这位成员。')
        if (target === member) throw new CommandError('房主可以通过离开房间退出。')
        const socket = target.socket
        removeMember(room, target)
        socket?.emit('removed', '你已被房主移出房间。')
        break
      }
      case 'chat': {
        const time = Date.now()
        if (!useToken(member.chatRate, 4, 1200, time)) throw new CommandError('消息发送太快了，请稍后再发。')
        const message: ChatMessage = {
          id: (room.chat.at(-1)?.id ?? 0) + 1, from: member.id, name: member.name,
          seat: member.seat, text: command.text, time,
        }
        room.chat.push(message)
        if (room.chat.length > chatLimit) room.chat.shift()
        for (const target of room.members.values()) target.socket?.emit('chat', message)
        return {}
      }
      case 'react':
        if (!useToken(connection.reactions, 4, 1000, Date.now())) throw new CommandError('表情发送太快了。')
        for (const target of room.members.values()) {
          target.socket?.emit('reaction', { id: member.id, emoji: command.emoji })
        }
        return {}
    }
    return { room }
  }

  function onConnection(socket: RoomSocket): void {
    if (connections.size >= MAX_CONNECTIONS) {
      // Deliver the namespace disconnect before the client closes its
      // transport, even when the initial polling upgrade is still in flight.
      socket.disconnect()
      return
    }
    const now = Date.now()
    const connection: Connection = {
      socket, membership: null,
      commands: { tokens: 24, updatedAt: now },
      reactions: { tokens: 4, updatedAt: now },
      detach() {
        socket.off('command', onCommand)
        socket.off('sync', onSync)
        socket.off('disconnect', onDisconnect)
      },
    }
    function onCommand(input: unknown, ack: (reply: Reply) => void): void {
      if (typeof ack !== 'function') return
      if (!useToken(connection.commands, 24, 100, Date.now())) {
        ack({ ok: false, error: '操作太快了，请稍后再试。', retryable: true })
        return
      }
      const parsed = commandSchema.safeParse(input)
      if (!parsed.success) {
        ack({ ok: false, error: '命令参数无效。' })
        return
      }
      let outcome: ReturnType<typeof dispatch>
      try {
        outcome = dispatch(connection, parsed.data)
      } catch (error) {
        if (error instanceof InvalidSession) ack({ ok: false, error: error.message, invalidSession: true })
        else if (error instanceof EntryBusy) ack({ ok: false, error: error.message, retryable: true })
        else if (error instanceof CommandError) ack({ ok: false, error: error.message })
        else {
          console.error('处理房间命令失败。', error)
          ack({ ok: false, error: '房间暂时无法完成操作。', retryable: true })
        }
        return
      }
      ack(outcome.session ? { ok: true, session: outcome.session } : { ok: true })
      if (outcome.room) broadcast(outcome.room)
      // Refill only this seat on resume. Newcomers cannot read earlier messages.
      if (parsed.data.type === 'resume' && connection.membership) {
        const { room, member } = connection.membership
        socket.emit('chatHistory', room.chat.filter(message => message.id > member.chatSince))
      }
    }
    function onSync(ack: (ok: boolean) => void): void {
      if (typeof ack !== 'function') return
      if (!useToken(connection.commands, 24, 100, Date.now())) {
        ack(false)
        return
      }
      const membership = connection.membership
      if (membership && membership.member.socket === socket) {
        sendMemberState(membership.room, membership.member)
      }
      ack(true)
    }
    function onDisconnect(): void {
      connection.detach()
      connections.delete(socket)
      const membership = connection.membership
      connection.membership = null
      if (!membership || membership.member.socket !== socket) return
      const { room, member } = membership
      member.socket = null
      updatePresence(room)
      broadcast(room)
    }
    connections.set(socket, connection)
    socket.on('command', onCommand)
    socket.on('sync', onSync)
    socket.on('disconnect', onDisconnect)
  }

  const sweep = setInterval(() => {
    const now = Date.now()
    for (const room of rooms.values()) {
      flushResult(room)
      pruneRoom(room, now)
    }
    for (const [source, bucket] of authSources) {
      if (now - bucket.updatedAt >= AUTH_IDLE_MS) authSources.delete(source)
    }
  }, SWEEP_MS).unref()
  io.on('connection', onConnection)

  return () => {
    if (disposed) return
    disposed = true
    io.off('connection', onConnection)
    clearInterval(sweep)
    for (const connection of connections.values()) connection.detach()
    for (const room of rooms.values()) {
      clearTurn(room)
      flushResult(room, true)
    }
    connections.clear()
    rooms.clear()
    authSources.clear()
    results.close()
  }
}
