import type {
  Action,
  Award,
  Card,
  Hand,
  HandStart,
  HandView,
  Legal,
  Street,
} from '../shared/game.js'
import { FULL_DECK, createShuffledDeck, formatCards } from './cards.js'
import { evaluateBestHand } from './evaluator.js'
import { buildPots, distributePot } from './pots.js'

const FULL_DECK_SET = new Set<string>(FULL_DECK)

interface InternalPlayer {
  id: string
  name: string
  seat: number
  stack: number
  cards: Card[]
  bet: number
  committed: number
  folded: boolean
  allIn: boolean
  action: string
  hasActed: boolean
  reopenThreshold: number
}

function validateStart(start: HandStart, customDeck?: readonly Card[]): void {
  if (!start || typeof start !== 'object') {
    throw new Error('开局参数无效')
  }
  if (!Array.isArray(start.players) || start.players.length < 2 || start.players.length > 9) {
    throw new Error('玩家人数必须在 2 到 9 人之间')
  }
  if (!Number.isSafeInteger(start.smallBlind) || start.smallBlind <= 0) {
    throw new Error('小盲注必须为正整数')
  }
  if (!Number.isSafeInteger(start.bigBlind) || start.bigBlind <= 0) {
    throw new Error('大盲注必须为正整数')
  }
  if (start.smallBlind > start.bigBlind) {
    throw new Error('小盲注不能大于大盲注')
  }

  const seenIds = new Set<string>()
  const seenSeats = new Set<number>()
  for (const p of start.players) {
    if (!p || typeof p !== 'object') {
      throw new Error('玩家信息无效')
    }
    if (typeof p.id !== 'string' || p.id.length === 0) {
      throw new Error('玩家 ID 必须为非空字符串')
    }
    if (seenIds.has(p.id)) {
      throw new Error(`玩家 ID 重复：${p.id}`)
    }
    seenIds.add(p.id)

    if (typeof p.name !== 'string') {
      throw new Error('玩家名称无效')
    }
    if (!Number.isSafeInteger(p.seat) || p.seat < 0 || p.seat > 8) {
      throw new Error('座位号必须为 0 到 8 的整数')
    }
    if (seenSeats.has(p.seat)) {
      throw new Error(`座位号重复：${p.seat}`)
    }
    seenSeats.add(p.seat)

    if (!Number.isSafeInteger(p.stack) || p.stack <= 0) {
      throw new Error('玩家筹码必须为正整数')
    }
  }

  if (typeof start.dealer !== 'string' || !seenIds.has(start.dealer)) {
    throw new Error('庄家 ID 不在参与玩家列表中')
  }

  if (customDeck !== undefined) {
    if (!Array.isArray(customDeck) || customDeck.length !== 52) {
      throw new Error('自定义牌堆必须包含 52 张牌')
    }
    const seenCards = new Set<string>()
    for (const c of customDeck) {
      if (!FULL_DECK_SET.has(c) || seenCards.has(c)) {
        throw new Error(`自定义牌堆存在无效或重复牌：${String(c)}`)
      }
      seenCards.add(c)
    }
  }
}

export function createHand(start: HandStart, customDeck?: readonly Card[]): Hand {
  validateStart(start, customDeck)

  const deck: Card[] = customDeck ? [...customDeck] : createShuffledDeck()
  let deckPos = 0

  function drawCard(): Card {
    if (deckPos >= deck.length) {
      throw new Error('牌堆已耗尽')
    }
    return deck[deckPos++]
  }

  function burnCard(): void {
    drawCard()
  }

  // Sort clockwise by seat ascending (0..8)
  const players: InternalPlayer[] = start.players
    .map((p) => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      stack: p.stack,
      cards: [] as Card[],
      bet: 0,
      committed: 0,
      folded: false,
      allIn: false,
      action: '',
      hasActed: false,
      reopenThreshold: 0,
    }))
    .sort((a, b) => a.seat - b.seat)

  const n = players.length
  const playerById = new Map<string, InternalPlayer>(players.map((p) => [p.id, p]))
  const dealerIdx = players.findIndex((p) => p.id === start.dealer)
  const sbIdx = n === 2 ? dealerIdx : (dealerIdx + 1) % n
  const bbIdx = n === 2 ? (dealerIdx + 1) % 2 : (dealerIdx + 2) % n

  const dealerId = players[dealerIdx].id
  const sbId = players[sbIdx].id
  const bbId = players[bbIdx].id

  const smallBlind = start.smallBlind
  const bigBlind = start.bigBlind

  let street: Street = 'preflop'
  const board: Card[] = []
  let pot = 0
  let currentBet = bigBlind
  let minRaiseIncrement = bigBlind
  let actorIdx: number | null = null
  let showdown = false
  const log: string[] = []
  const awards: Award[] = []

  function commitChips(p: InternalPlayer, requested: number): number {
    const actual = Math.min(p.stack, Math.max(0, requested))
    p.stack -= actual
    p.bet += actual
    p.committed += actual
    pot += actual
    if (p.stack === 0) {
      p.allIn = true
    }
    return actual
  }

  function getRemaining(): InternalPlayer[] {
    return players.filter((p) => !p.folded)
  }

  function getCanAct(): InternalPlayer[] {
    return players.filter((p) => !p.folded && !p.allIn)
  }

  function getMaxOpponentBet(p: InternalPlayer): number {
    let maxOpp = 0
    for (const q of players) {
      if (q !== p && !q.folded && q.bet > maxOpp) {
        maxOpp = q.bet
      }
    }
    return maxOpp
  }

  function getBettingContext(p: InternalPlayer): {
    otherCanAct: number
    effectiveBet: number
    toCallRaw: number
    reopened: boolean
    legal: Legal
  } {
    let otherCanAct = 0
    for (const q of players) {
      if (q !== p && !q.folded && !q.allIn) {
        otherCanAct++
      }
    }
    const effectiveBet = otherCanAct > 0 ? currentBet : getMaxOpponentBet(p)
    const toCallRaw = Math.max(0, effectiveBet - p.bet)
    const call = Math.min(toCallRaw, p.stack)
    const max = p.bet + p.stack
    const fullMin = effectiveBet + minRaiseIncrement
    const min = Math.min(fullMin, max)
    const reopened = !p.hasActed || effectiveBet >= p.reopenThreshold
    const canRaise = otherCanAct > 0 && p.stack > toCallRaw && reopened
    return {
      otherCanAct,
      effectiveBet,
      toCallRaw,
      reopened,
      legal: { call, min, max, canRaise },
    }
  }

  function refundUncalledBet(): void {
    let maxBet = -1
    let secondMaxBet = -1
    let maxIdx = -1
    for (let i = 0; i < n; i++) {
      const b = players[i].bet
      if (b > maxBet) {
        secondMaxBet = maxBet
        maxBet = b
        maxIdx = i
      } else if (b > secondMaxBet) {
        secondMaxBet = b
      }
    }
    if (maxIdx >= 0 && maxBet > secondMaxBet) {
      const refund = maxBet - secondMaxBet
      const p = players[maxIdx]
      p.stack += refund
      p.bet -= refund
      p.committed -= refund
      pot -= refund
      if (p.stack > 0) {
        p.allIn = false
      }
      log.push(`退还 ${p.name} 无人跟注筹码 ${refund}`)
    }
  }

  function clearStreetBets(): void {
    for (const p of players) {
      p.bet = 0
      p.hasActed = false
      p.reopenThreshold = 0
    }
    currentBet = 0
    minRaiseIncrement = bigBlind
  }

  function finishByFold(winner: InternalPlayer): void {
    refundUncalledBet()
    clearStreetBets()
    showdown = false
    street = 'finished'
    actorIdx = null

    winner.stack += pot
    const reason = '主池 · 对手全部弃牌'
    awards.push({
      id: winner.id,
      amount: pot,
      reason,
      best: [],
    })
    log.push(`${winner.name} 赢得主池 ${pot}（对手全部弃牌）`)
  }

  function runShowdown(): void {
    showdown = true
    street = 'finished'
    actorIdx = null

    const remaining = getRemaining()
    const evalMap = new Map<string, ReturnType<typeof evaluateBestHand>>()
    for (const p of remaining) {
      // Board cards first so pure board-play cleanly selects the 5 community cards
      evalMap.set(p.id, evaluateBestHand([...board, ...p.cards]))
    }

    const orderFromLeftOfDealer: string[] = []
    for (let offset = 1; offset <= n; offset++) {
      orderFromLeftOfDealer.push(players[(dealerIdx + offset) % n].id)
    }

    for (const id of orderFromLeftOfDealer) {
      const p = playerById.get(id)!
      if (p.folded) continue
      const ev = evalMap.get(id)!
      log.push(`摊牌：${p.name} 亮出 ${formatCards(p.cards)}（${ev.name}）`)
    }

    const pots = buildPots(players)
    for (const potSlice of pots) {
      if (potSlice.eligible.length === 1) {
        const winnerId = potSlice.eligible[0]
        const winner = playerById.get(winnerId)!
        winner.stack += potSlice.amount
        awards.push({
          id: winnerId,
          amount: potSlice.amount,
          reason: `${potSlice.name} · 无人竞争`,
          best: [],
        })
        log.push(`${winner.name} 收下${potSlice.name} ${potSlice.amount}（无人竞争）`)
        continue
      }

      let maxScore = -1
      for (const id of potSlice.eligible) {
        const score = evalMap.get(id)!.score
        if (score > maxScore) {
          maxScore = score
        }
      }
      const winnerIds = potSlice.eligible.filter((id) => evalMap.get(id)!.score === maxScore)
      const payouts = distributePot(potSlice.amount, winnerIds, orderFromLeftOfDealer)

      for (const { id, amount } of payouts) {
        const winner = playerById.get(id)!
        const ev = evalMap.get(id)!
        winner.stack += amount
        const reason =
          payouts.length > 1
            ? `${potSlice.name} · 平分 · ${ev.name}`
            : `${potSlice.name} · ${ev.name}`
        awards.push({
          id,
          amount,
          reason,
          best: [...ev.best],
        })
        log.push(
          payouts.length > 1
            ? `${winner.name} 平分${potSlice.name}获得 ${amount}（${ev.name}）`
            : `${winner.name} 赢得${potSlice.name} ${amount}（${ev.name}）`,
        )
      }
    }
  }

  function dealNextCommunityStreet(): void {
    if (street === 'preflop') {
      burnCard()
      const flop = [drawCard(), drawCard(), drawCard()]
      board.push(...flop)
      street = 'flop'
      log.push(`翻牌：${formatCards(flop)}`)
    } else if (street === 'flop') {
      burnCard()
      const turn = drawCard()
      board.push(turn)
      street = 'turn'
      log.push(`转牌：${formatCards([turn])}`)
    } else if (street === 'turn') {
      burnCard()
      const river = drawCard()
      board.push(river)
      street = 'river'
      log.push(`河牌：${formatCards([river])}`)
    }
  }

  function endCurrentStreet(): void {
    refundUncalledBet()
    clearStreetBets()

    if (street === 'river') {
      runShowdown()
      return
    }

    const canAct = getCanAct()
    if (canAct.length <= 1) {
      // Auto-runout remaining community cards with burn cards before each street
      while (board.length < 5) {
        dealNextCommunityStreet()
      }
      runShowdown()
      return
    }

    // Advance to next betting street
    dealNextCommunityStreet()
    for (const p of players) {
      if (!p.folded && !p.allIn) {
        p.action = ''
      }
    }

    // First to act postflop: clockwise starting left of dealer
    for (let offset = 1; offset <= n; offset++) {
      const idx = (dealerIdx + offset) % n
      if (!players[idx].folded && !players[idx].allIn) {
        actorIdx = idx
        return
      }
    }
  }

  function advanceTurn(fromIdx: number): void {
    const remaining = getRemaining()
    if (remaining.length === 1) {
      finishByFold(remaining[0])
      return
    }

    const canAct = getCanAct()
    if (canAct.length === 0) {
      endCurrentStreet()
      return
    }

    if (canAct.length === 1) {
      const sole = canAct[0]
      const maxOpp = getMaxOpponentBet(sole)
      if (sole.bet >= maxOpp) {
        endCurrentStreet()
        return
      }
      actorIdx = players.indexOf(sole)
      return
    }

    // 2+ players can act: street ends when all of them have acted and matched currentBet
    const allSettled = canAct.every((p) => p.hasActed && p.bet === currentBet)
    if (allSettled) {
      endCurrentStreet()
      return
    }

    for (let offset = 1; offset <= n; offset++) {
      const idx = (fromIdx + offset) % n
      const candidate = players[idx]
      if (!candidate.folded && !candidate.allIn && (!candidate.hasActed || candidate.bet < currentBet)) {
        actorIdx = idx
        return
      }
    }

    // Fallback (unreachable given !allSettled)
    endCurrentStreet()
  }

  // The button receives the last card in each round, including heads-up.
  for (let round = 0; round < 2; round++) {
    for (let offset = 1; offset <= n; offset++) {
      players[(dealerIdx + offset) % n].cards.push(drawCard())
    }
  }

  log.push(`开局：庄家 ${players[dealerIdx].name}，盲注 ${smallBlind}/${bigBlind}`)

  // Post Small Blind and Big Blind
  const sbPlayer = players[sbIdx]
  const sbPaid = commitChips(sbPlayer, smallBlind)
  sbPlayer.action = sbPlayer.allIn ? `小盲全下 ${sbPaid}` : `小盲 ${sbPaid}`
  log.push(`${sbPlayer.name} 下小盲 ${sbPaid}${sbPlayer.allIn ? '（全下）' : ''}`)

  const bbPlayer = players[bbIdx]
  const bbPaid = commitChips(bbPlayer, bigBlind)
  bbPlayer.action = bbPlayer.allIn ? `大盲全下 ${bbPaid}` : `大盲 ${bbPaid}`
  log.push(`${bbPlayer.name} 下大盲 ${bbPaid}${bbPlayer.allIn ? '（全下）' : ''}`)

  // Determine first preflop actor (left of BB), or auto-runout if blinds closed action
  advanceTurn(bbIdx)

  function act(playerId: string, action: Action): void {
    if (street === 'finished') {
      throw new Error('本手牌局已结束，无法继续行动')
    }
    if (typeof playerId !== 'string' || !playerById.has(playerId)) {
      throw new Error('玩家不在本手牌局中')
    }
    if (actorIdx === null || players[actorIdx].id !== playerId) {
      throw new Error('尚未轮到该玩家行动')
    }
    if (!action || typeof action !== 'object') {
      throw new Error('行动参数无效')
    }

    const p = players[actorIdx]
    const ctx = getBettingContext(p)
    const { legal } = ctx

    // Validate completely before mutating state
    if (action.type === 'fold') {
      // Always legal when it's the player's turn
    } else if (action.type === 'check') {
      if (legal.call > 0) {
        throw new Error(`当前需跟注 ${legal.call}，不能过牌`)
      }
    } else if (action.type === 'call') {
      if (legal.call === 0) {
        throw new Error('当前无需跟注，请选择过牌、下注或弃牌')
      }
    } else if (action.type === 'raise') {
      if (typeof action.to !== 'number' || !Number.isSafeInteger(action.to)) {
        throw new Error('加注金额必须为整数')
      }
      if (!legal.canRaise) {
        if (ctx.otherCanAct === 0) {
          throw new Error('其余对手均已全下，无法加注')
        }
        if (p.stack <= ctx.toCallRaw) {
          throw new Error('筹码不足，无法加注')
        }
        throw new Error('不足额全下未重新开放加注，只能弃牌或跟注')
      }
      if (action.to < legal.min) {
        throw new Error(`加注总额不能低于最小有效加注 ${legal.min}`)
      }
      if (action.to > legal.max) {
        throw new Error(`加注总额不能超过可用筹码上限 ${legal.max}`)
      }
    } else {
      throw new Error('不支持的行动类型')
    }

    // Apply validated action
    const actingIndex = actorIdx
    if (action.type === 'fold') {
      p.folded = true
      p.hasActed = true
      p.action = '已弃牌'
      log.push(`${p.name} 弃牌`)
    } else if (action.type === 'check') {
      p.hasActed = true
      p.reopenThreshold = ctx.effectiveBet + minRaiseIncrement
      p.action = '过牌'
      log.push(`${p.name} 过牌`)
    } else if (action.type === 'call') {
      const paid = commitChips(p, legal.call)
      p.hasActed = true
      p.reopenThreshold = ctx.effectiveBet + minRaiseIncrement
      if (p.allIn) {
        p.action = `跟注全下 ${paid}`
        log.push(`${p.name} 跟注 ${paid}（全下）`)
      } else {
        p.action = `跟注 ${paid}`
        log.push(`${p.name} 跟注 ${paid}`)
      }
    } else if (action.type === 'raise') {
      const prevBet = ctx.effectiveBet
      const add = action.to - p.bet
      commitChips(p, add)
      const raiseDelta = p.bet - prevBet
      currentBet = p.bet
      if (raiseDelta >= minRaiseIncrement) {
        minRaiseIncrement = raiseDelta
      }
      p.hasActed = true
      p.reopenThreshold = currentBet + minRaiseIncrement

      if (p.allIn) {
        p.action = `全下 ${p.bet}`
        log.push(
          prevBet === 0 ? `${p.name} 全下下注 ${p.bet}` : `${p.name} 全下加注到 ${p.bet}`,
        )
      } else if (prevBet === 0) {
        p.action = `下注 ${p.bet}`
        log.push(`${p.name} 下注 ${p.bet}`)
      } else {
        p.action = `加注到 ${p.bet}`
        log.push(`${p.name} 加注到 ${p.bet}`)
      }
    }

    advanceTurn(actingIndex)
  }

  function withdraw(playerId: string): void {
    const p = playerById.get(playerId)
    if (!p || actorIdx === null || p.folded || p.allIn) return
    p.folded = true
    p.action = '已弃牌'
    log.push(`${p.name} 离桌弃牌`)
    // Re-evaluate the pot and any forced runout before the next action.
    // Start at the original actor, skipping them only if they just folded.
    advanceTurn((actorIdx + n - 1) % n)
  }

  function view(viewerId?: string): HandView {
    const currentActor = actorIdx !== null ? players[actorIdx] : null
    const actorId = currentActor ? currentActor.id : null
    const legal =
      currentActor && viewerId !== undefined && viewerId === actorId
        ? getBettingContext(currentActor).legal
        : null

    return {
      street,
      board: [...board],
      players: players.map((p) => {
        const reveal = p.id === viewerId || (showdown && !p.folded)
        return {
          id: p.id,
          name: p.name,
          seat: p.seat,
          stack: p.stack,
          cards: reveal ? [...p.cards] : [],
          bet: p.bet,
          committed: p.committed,
          folded: p.folded,
          allIn: p.allIn,
          action: p.action,
        }
      }),
      dealer: dealerId,
      sb: sbId,
      bb: bbId,
      actor: actorId,
      pot,
      legal,
      log: [...log],
      awards: awards.map((a) => ({
        id: a.id,
        amount: a.amount,
        reason: a.reason,
        best: [...a.best],
      })),
    }
  }

  return { act, withdraw, view }
}
