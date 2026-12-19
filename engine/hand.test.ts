import { describe, expect, it } from 'vitest'
import type { Action, Card, Entrant, Hand, HandStart, HandView } from '../shared/game.js'
import { FULL_DECK, formatCard } from './cards.js'
import { createHand } from './hand.js'
import { newHand } from './index.js'

/**
 * Helper to build a valid 52-card deterministic deck where the given prefix cards
 * are dealt in exact order (from the button's left, then burn/flop/burn/turn/burn/river).
 */
function buildDeck(prefix: Card[]): Card[] {
  const used = new Set<Card>(prefix)
  const rest = FULL_DECK.filter((c) => !used.has(c))
  return [...prefix, ...rest]
}

/**
 * Helper to construct a deterministic deck given per-player hole cards (in SB-first clockwise order)
 * plus explicit burns and community cards.
 */
function rigDeal(opts: {
  holesFromSb: [Card, Card][]
  burnFlop?: Card
  flop: [Card, Card, Card]
  burnTurn?: Card
  turn: Card
  burnRiver?: Card
  river: Card
}): Card[] {
  const n = opts.holesFromSb.length
  const reserved = new Set<Card>([
    ...opts.holesFromSb.flat(),
    ...opts.flop,
    opts.turn,
    opts.river,
    ...(opts.burnFlop ? [opts.burnFlop] : []),
    ...(opts.burnTurn ? [opts.burnTurn] : []),
    ...(opts.burnRiver ? [opts.burnRiver] : []),
  ])
  const spares = FULL_DECK.filter((c) => !reserved.has(c))
  let spareIdx = 0
  const pickSpare = () => spares[spareIdx++]

  const burnFlop = opts.burnFlop ?? pickSpare()
  const burnTurn = opts.burnTurn ?? pickSpare()
  const burnRiver = opts.burnRiver ?? pickSpare()

  const prefix: Card[] = []
  // Fixtures specify SB first. Heads-up, the BB is left of the button.
  const order = n === 2 ? [...opts.holesFromSb].reverse() : opts.holesFromSb
  for (const cards of order) prefix.push(cards[0])
  for (const cards of order) prefix.push(cards[1])
  // Burn + Flop + Burn + Turn + Burn + River
  prefix.push(burnFlop, ...opts.flop, burnTurn, opts.turn, burnRiver, opts.river)

  return buildDeck(prefix)
}

function assertChipConservation(view: HandView, initialTotal: number): void {
  const stackSum = view.players.reduce((s, p) => s + p.stack, 0)
  const committedSum = view.players.reduce((s, p) => s + p.committed, 0)

  if (view.street === 'finished') {
    expect(stackSum).toBe(initialTotal)
    expect(committedSum).toBe(view.pot)
    const awardSum = view.awards.reduce((s, a) => s + a.amount, 0)
    expect(awardSum).toBe(view.pot)
    expect(view.actor).toBeNull()
    expect(view.legal).toBeNull()
    for (const p of view.players) {
      expect(p.bet).toBe(0)
    }
  } else {
    expect(stackSum + view.pot).toBe(initialTotal)
    expect(committedSum).toBe(view.pot)
    expect(view.awards).toEqual([])
  }
}

function assertThrowsChineseUnchanged(hand: Hand, playerId: string, action: Action, viewerId?: string): void {
  const beforeSpec = hand.view()
  const beforeViewer = viewerId ? hand.view(viewerId) : null
  let caught: unknown
  try {
    hand.act(playerId, action)
  } catch (err) {
    caught = err
  }
  expect(caught).toBeInstanceOf(Error)
  // Must contain Chinese characters
  expect((caught as Error).message).toMatch(/[\u4e00-\u9fff]/)
  expect(hand.view()).toEqual(beforeSpec)
  if (viewerId) {
    expect(hand.view(viewerId)).toEqual(beforeViewer)
  }
}

describe('Voluntary withdrawal', () => {
  function deal() {
    const players = ['a', 'b', 'c', 'd'].map((id, seat) => ({ id, name: id, seat, stack: 2000 }))
    return newHand({ players, dealer: 'a', smallBlind: 10, bigBlind: 20 })
  }

  it('folds immediately, preserves action order, and never exposes withdrawn cards', () => {
    const hand = deal()
    hand.withdraw('b')
    expect(hand.view().actor).toBe('d')
    hand.withdraw('d')
    expect(hand.view().actor).toBe('a')
    hand.act('a', { type: 'raise', to: 2000 })
    hand.withdraw('a')
    expect(hand.view().actor).toBe('c')
    hand.act('c', { type: 'call' })
    const done = hand.view()
    expect(done.street).toBe('finished')
    expect(done.players.map(p => p.cards.length)).toEqual([2, 0, 2, 0])
    expect(done.players.map(p => p.folded)).toEqual([false, true, false, true])
    assertChipConservation(done, 8000)
    hand.withdraw('c')
    expect(hand.view()).toEqual(done)
  })

  it('allows a withdrawal to close a street without skipping the next street’s first actor', () => {
    const hand = deal()
    hand.act('d', { type: 'call' })
    hand.act('a', { type: 'call' })
    hand.act('b', { type: 'call' })
    hand.withdraw('c')
    expect(hand.view()).toMatchObject({ street: 'flop', actor: 'b' })
    hand.withdraw('a')
    hand.act('b', { type: 'check' })
    hand.act('d', { type: 'check' })
    expect(hand.view()).toMatchObject({ street: 'turn', actor: 'b' })
    hand.withdraw('d')
    expect(hand.view().awards).toMatchObject([{ id: 'b', amount: 80 }])
    assertChipConservation(hand.view(), 8000)
  })
})

describe('Input Validation & Basic Entry Point', () => {
  it('validates HandStart parameters and throws Chinese errors on bad inputs', () => {
    const valid: HandStart = {
      players: [
        { id: 'a', name: '甲', seat: 1, stack: 1000 },
        { id: 'b', name: '乙', seat: 5, stack: 1000 },
      ],
      dealer: 'a',
      smallBlind: 10,
      bigBlind: 20,
    }

    const badStarts: HandStart[] = [
      { ...valid, players: [valid.players[0]] }, // 1 player
      {
        ...valid,
        players: Array.from({ length: 10 }, (_, i) => ({
          id: `p${i}`,
          name: `P${i}`,
          seat: i % 9,
          stack: 1000,
        })),
        dealer: 'p0',
      }, // 10 players
      {
        ...valid,
        players: [
          { id: 'a', name: '甲', seat: 1, stack: 1000 },
          { id: 'a', name: '乙', seat: 2, stack: 1000 },
        ],
      }, // duplicate id
      {
        ...valid,
        players: [
          { id: 'a', name: '甲', seat: 3, stack: 1000 },
          { id: 'b', name: '乙', seat: 3, stack: 1000 },
        ],
      }, // duplicate seat
      {
        ...valid,
        players: [
          { id: 'a', name: '甲', seat: 9, stack: 1000 },
          { id: 'b', name: '乙', seat: 1, stack: 1000 },
        ],
      }, // seat > 8
      {
        ...valid,
        players: [
          { id: 'a', name: '甲', seat: -1, stack: 1000 },
          { id: 'b', name: '乙', seat: 1, stack: 1000 },
        ],
      }, // seat < 0
      {
        ...valid,
        players: [
          { id: 'a', name: '甲', seat: 0, stack: 0 },
          { id: 'b', name: '乙', seat: 1, stack: 1000 },
        ],
      }, // zero stack
      { ...valid, dealer: 'missing' }, // invalid dealer
      { ...valid, smallBlind: 0, bigBlind: 20 },
      { ...valid, smallBlind: 30, bigBlind: 20 }, // SB > BB
      { ...valid, smallBlind: 10.5, bigBlind: 20 }, // non-integer
    ]

    for (const bad of badStarts) {
      expect(() => newHand(bad)).toThrow(/[\u4e00-\u9fff]/)
    }
  })

  it('deals unique cards with no duplicates across 9 players and full board', () => {
    const players: Entrant[] = [8, 0, 5, 2, 7, 1, 6, 3, 4].map((seat, idx) => ({
      id: `p${idx}`,
      name: `玩家${idx}`,
      seat,
      stack: 2000,
    }))
    const hand = newHand({ players, dealer: 'p0', smallBlind: 10, bigBlind: 20 })

    // Everyone checks/calls to showdown
    while (hand.view().street !== 'finished') {
      const spec = hand.view()
      const actor = spec.actor!
      const legal = hand.view(actor).legal!
      hand.act(actor, legal.call === 0 ? { type: 'check' } : { type: 'call' })
    }

    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.board).toHaveLength(5)
    const allDealt: Card[] = [...fin.board]
    for (const p of fin.players) {
      expect(p.cards).toHaveLength(2)
      allDealt.push(...p.cards)
    }
    expect(allDealt).toHaveLength(23)
    expect(new Set(allDealt).size).toBe(23)
    assertChipConservation(fin, 9 * 2000)
  })
})

describe('Positions, Sparse Seats, Action Order, and Burn Cards', () => {
  it('deals both rounds to the big blind first in heads-up play', () => {
    const hand = createHand({
      players: [
        { id: 'btn', name: '庄', seat: 3, stack: 100 },
        { id: 'bb', name: '大盲', seat: 8, stack: 100 },
      ],
      dealer: 'btn', smallBlind: 5, bigBlind: 10,
    }, buildDeck(['As', 'Qs', 'Ks', 'Js']))
    expect(hand.view('bb').players[1].cards).toEqual(['As', 'Ks'])
    expect(hand.view('btn').players[0].cards).toEqual(['Qs', 'Js'])
  })

  it('enforces Heads-Up Dealer=SB, preflop SB first / BB option, postflop BB first on sparse seats', () => {
    const start: HandStart = {
      players: [
        { id: 'alice', name: '爱丽丝', seat: 7, stack: 1000 },
        { id: 'bob', name: '鲍勃', seat: 2, stack: 1000 },
      ],
      dealer: 'alice',
      smallBlind: 10,
      bigBlind: 20,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['As', 'Ks'], // alice (dealer/SB)
        ['Qh', 'Qd'], // bob (BB)
      ],
      burnFlop: '2c',
      flop: ['Ah', '7c', '3d'],
      burnTurn: '4c',
      turn: '9s',
      burnRiver: '5c',
      river: '2s',
    })
    const hand = createHand(start, deck)

    const v0 = hand.view()
    // Sorted by seat ascending: bob (2), alice (7)
    expect(v0.players.map((p) => p.id)).toEqual(['bob', 'alice'])
    expect(v0.dealer).toBe('alice')
    expect(v0.sb).toBe('alice')
    expect(v0.bb).toBe('bob')
    expect(v0.actor).toBe('alice') // Heads-Up: SB/Dealer acts first preflop
    expect(v0.pot).toBe(30)
    assertChipConservation(v0, 2000)

    // Alice limps (calls 10)
    expect(hand.view('alice').legal).toEqual({ call: 10, min: 40, max: 1000, canRaise: true })
    hand.act('alice', { type: 'call' })

    // Bob (BB) gets preflop option
    const v1 = hand.view('bob')
    expect(v1.street).toBe('preflop')
    expect(v1.actor).toBe('bob')
    expect(v1.legal).toEqual({ call: 0, min: 40, max: 1000, canRaise: true })
    hand.act('bob', { type: 'check' })

    // Flop dealt (burned 2c, dealt Ah 7c 3d); BB (bob) acts first postflop
    const v2 = hand.view()
    expect(v2.street).toBe('flop')
    expect(v2.board).toEqual(['Ah', '7c', '3d'])
    expect(v2.board).not.toContain('2c')
    expect(v2.actor).toBe('bob')

    hand.act('bob', { type: 'check' })
    expect(hand.view().actor).toBe('alice')
    hand.act('alice', { type: 'check' })

    // Turn dealt (burned 4c, dealt 9s); BB acts first
    const v3 = hand.view()
    expect(v3.street).toBe('turn')
    expect(v3.board).toEqual(['Ah', '7c', '3d', '9s'])
    expect(v3.actor).toBe('bob')

    hand.act('bob', { type: 'check' })
    hand.act('alice', { type: 'check' })

    // River dealt (burned 5c, dealt 2s); BB acts first
    const v4 = hand.view()
    expect(v4.street).toBe('river')
    expect(v4.board).toEqual(['Ah', '7c', '3d', '9s', '2s'])
    expect(v4.actor).toBe('bob')

    hand.act('bob', { type: 'check' })
    hand.act('alice', { type: 'check' })

    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.awards).toHaveLength(1)
    expect(fin.awards[0].id).toBe('alice')
    expect(fin.awards[0].amount).toBe(40)
    expect(fin.awards[0].best).toEqual(['As', 'Ah', 'Ks', '9s', '7c'])
    // Burned cards never appeared anywhere
    expect(fin.board).not.toContain('2c')
    expect(fin.board).not.toContain('4c')
    expect(fin.board).not.toContain('5c')
    assertChipConservation(fin, 2000)
  })

  it('handles 4-player sparse seats clockwise order, BB option raise, and postflop order', () => {
    // Sparse seats: 1, 3, 6, 8 passed out of order
    const start: HandStart = {
      players: [
        { id: 'd', name: '庄家', seat: 6, stack: 1000 },
        { id: 'sb', name: '小盲', seat: 8, stack: 1000 },
        { id: 'bb', name: '大盲', seat: 1, stack: 1000 },
        { id: 'utg', name: '枪口', seat: 3, stack: 1000 },
      ],
      dealer: 'd',
      smallBlind: 10,
      bigBlind: 20,
    }
    const hand = newHand(start)
    const v0 = hand.view()
    expect(v0.players.map((p) => p.seat)).toEqual([1, 3, 6, 8])
    expect(v0.dealer).toBe('d')
    expect(v0.sb).toBe('sb')
    expect(v0.bb).toBe('bb')
    expect(v0.actor).toBe('utg') // left of BB (seat 1 -> seat 3)

    hand.act('utg', { type: 'call' })
    expect(hand.view().actor).toBe('d')
    hand.act('d', { type: 'fold' })
    expect(hand.view().actor).toBe('sb')
    hand.act('sb', { type: 'call' })
    expect(hand.view().actor).toBe('bb')

    // BB exercises option and raises to 80
    expect(hand.view('bb').legal).toEqual({ call: 0, min: 40, max: 1000, canRaise: true })
    hand.act('bb', { type: 'raise', to: 80 })

    expect(hand.view().actor).toBe('utg')
    expect(hand.view('utg').legal).toEqual({ call: 60, min: 140, max: 1000, canRaise: true })
    hand.act('utg', { type: 'call' })
    expect(hand.view().actor).toBe('sb')
    hand.act('sb', { type: 'call' })

    // Flop: SB (seat 8, left of dealer seat 6) acts first!
    const vf = hand.view()
    expect(vf.street).toBe('flop')
    expect(vf.actor).toBe('sb')
    expect(vf.pot).toBe(240)
    assertChipConservation(vf, 4000)

    hand.act('sb', { type: 'check' })
    expect(hand.view().actor).toBe('bb')
    hand.act('bb', { type: 'check' })
    expect(hand.view().actor).toBe('utg')
  })
})

describe('Short-Stacked Blinds', () => {
  it('auto-runs out and refunds excess when HU SB is short all-in (< BB)', () => {
    const start: HandStart = {
      players: [
        { id: 'sb', name: '小盲', seat: 0, stack: 5 },
        { id: 'bb', name: '大盲', seat: 4, stack: 1000 },
      ],
      dealer: 'sb',
      smallBlind: 10,
      bigBlind: 20,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['As', 'Ah'], // sb wins
        ['Kd', 'Kc'],
      ],
      flop: ['2c', '7d', '9h'],
      turn: 'Ts',
      river: '3c',
    })
    const hand = createHand(start, deck)
    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.board).toHaveLength(5)
    expect(fin.pot).toBe(10) // 5 from SB + 5 matched by BB (15 refunded to BB)
    expect(fin.players.find((p) => p.id === 'sb')!.stack).toBe(10)
    expect(fin.players.find((p) => p.id === 'bb')!.stack).toBe(995)
    expect(fin.log.some((l) => l.includes('退还') && l.includes('15'))).toBe(true)
    assertChipConservation(fin, 1005)
  })

  it('auto-runs out and refunds excess when HU BB is short all-in (< SB)', () => {
    const start: HandStart = {
      players: [
        { id: 'sb', name: '小盲', seat: 0, stack: 1000 },
        { id: 'bb', name: '大盲', seat: 4, stack: 5 },
      ],
      dealer: 'sb',
      smallBlind: 10,
      bigBlind: 20,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['7d', '2c'],
        ['As', 'Ah'], // bb wins
      ],
      flop: ['Ac', 'Kd', '9h'],
      turn: 'Ts',
      river: '3c',
    })
    const hand = createHand(start, deck)
    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.pot).toBe(10) // 5 refunded to SB
    expect(fin.players.find((p) => p.id === 'bb')!.stack).toBe(10)
    expect(fin.players.find((p) => p.id === 'sb')!.stack).toBe(995)
    assertChipConservation(fin, 1005)
  })

  it('lets HU SB call exact difference (5) or fold when BB is short all-in between SB and BB (15)', () => {
    const start: HandStart = {
      players: [
        { id: 'sb', name: '小盲', seat: 0, stack: 1000 },
        { id: 'bb', name: '大盲', seat: 1, stack: 15 },
      ],
      dealer: 'sb',
      smallBlind: 10,
      bigBlind: 20,
    }

    // Branch 1: SB calls 5 -> runs out for pot 30
    const deck = rigDeal({
      holesFromSb: [
        ['As', 'Ah'],
        ['Kd', 'Kc'],
      ],
      flop: ['2c', '7d', '9h'],
      turn: 'Ts',
      river: '3c',
    })
    const handCall = createHand(start, deck)
    expect(handCall.view().actor).toBe('sb')
    expect(handCall.view('sb').legal).toEqual({ call: 5, min: 35, max: 1000, canRaise: false })
    assertThrowsChineseUnchanged(handCall, 'sb', { type: 'raise', to: 40 }, 'sb')
    handCall.act('sb', { type: 'call' })
    const finCall = handCall.view()
    expect(finCall.street).toBe('finished')
    expect(finCall.pot).toBe(30)
    expect(finCall.players.find((p) => p.id === 'sb')!.stack).toBe(1015)
    expect(finCall.players.find((p) => p.id === 'bb')!.stack).toBe(0)
    assertChipConservation(finCall, 1015)

    // Branch 2: SB folds -> BB wins 20 (5 uncalled refunded to BB -> net +10) without revealing cards
    const handFold = createHand(start, deck)
    handFold.act('sb', { type: 'fold' })
    const finFold = handFold.view()
    expect(finFold.street).toBe('finished')
    expect(finFold.players.find((p) => p.id === 'bb')!.stack).toBe(25)
    expect(finFold.players.find((p) => p.id === 'sb')!.stack).toBe(990)
    expect(finFold.players.every((p) => p.cards.length === 0)).toBe(true) // spectator sees no cards!
    assertChipConservation(finFold, 1015)
  })

  it('uses full BB bring-in in 3-way when BB is short all-in, then adjusts to exact call if BTN folds', () => {
    const start: HandStart = {
      players: [
        { id: 'btn', name: '庄家', seat: 0, stack: 1000 },
        { id: 'sb', name: '小盲', seat: 2, stack: 1000 },
        { id: 'bb', name: '大盲', seat: 4, stack: 15 },
      ],
      dealer: 'btn',
      smallBlind: 10,
      bigBlind: 20,
    }

    // Subcase A: BTN calls full BB (20), SB completes to 20 -> flop with main pot 45 & side pot 10
    const handA = newHand(start)
    expect(handA.view().actor).toBe('btn')
    expect(handA.view('btn').legal).toEqual({ call: 20, min: 40, max: 1000, canRaise: true })
    handA.act('btn', { type: 'call' })
    expect(handA.view().actor).toBe('sb')
    expect(handA.view('sb').legal).toEqual({ call: 10, min: 40, max: 1000, canRaise: true })
    handA.act('sb', { type: 'call' })
    expect(handA.view().street).toBe('flop')
    expect(handA.view().pot).toBe(55)
    assertChipConservation(handA.view(), 2015)

    // Subcase B: BTN folds -> SB only faces 5 to match BB's 15, cannot raise
    const handB = newHand(start)
    handB.act('btn', { type: 'fold' })
    expect(handB.view().actor).toBe('sb')
    expect(handB.view('sb').legal).toEqual({ call: 5, min: 35, max: 1000, canRaise: false })
    handB.act('sb', { type: 'call' })
    expect(handB.view().street).toBe('finished')
    expect(handB.view().pot).toBe(30)
    assertChipConservation(handB.view(), 2015)
  })

  it('auto-runs out immediately in newHand when both blinds are short all-in', () => {
    const start: HandStart = {
      players: [
        { id: 'sb', name: '小盲', seat: 1, stack: 7 },
        { id: 'bb', name: '大盲', seat: 6, stack: 12 },
      ],
      dealer: 'sb',
      smallBlind: 10,
      bigBlind: 20,
    }
    const hand = newHand(start)
    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.board).toHaveLength(5)
    expect(fin.pot).toBe(14) // 5 refunded to BB
    assertChipConservation(fin, 19)
  })
})

describe('Raising Rules, Short All-In, and Cumulative Under-Raises Reopening', () => {
  it('enforces minimum valid raise and allows short all-in raise where min === max', () => {
    const start: HandStart = {
      players: [
        { id: 'btn', name: '庄', seat: 0, stack: 1000 },
        { id: 'sb', name: '小盲', seat: 1, stack: 35 }, // short stack
        { id: 'bb', name: '大盲', seat: 2, stack: 1000 },
      ],
      dealer: 'btn',
      smallBlind: 10,
      bigBlind: 20,
    }
    const hand = newHand(start)
    hand.act('btn', { type: 'call' }) // 20

    // SB has 25 left, bet 10 -> max = 35 < fullMin (40), so min === max === 35!
    expect(hand.view('sb').legal).toEqual({ call: 10, min: 35, max: 35, canRaise: true })
    assertThrowsChineseUnchanged(hand, 'sb', { type: 'raise', to: 30 }, 'sb')
    assertThrowsChineseUnchanged(hand, 'sb', { type: 'raise', to: 36 }, 'sb')
    hand.act('sb', { type: 'raise', to: 35 }) // short all-in (+15 < 20)

    // BB has NOT acted voluntarily yet -> BB CAN raise, min = 35 + 20 = 55!
    expect(hand.view().actor).toBe('bb')
    expect(hand.view('bb').legal).toEqual({ call: 15, min: 55, max: 1000, canRaise: true })
    assertThrowsChineseUnchanged(hand, 'bb', { type: 'raise', to: 54 }, 'bb')
    hand.act('bb', { type: 'call' }) // calls 15 -> bet 35

    // Action returns to BTN (already acted at 20): facing +15 < 20 -> NOT reopened!
    expect(hand.view().actor).toBe('btn')
    expect(hand.view('btn').legal).toEqual({ call: 15, min: 55, max: 1000, canRaise: false })
    assertThrowsChineseUnchanged(hand, 'btn', { type: 'raise', to: 55 }, 'btn')
    hand.act('btn', { type: 'call' })

    expect(hand.view().street).toBe('flop')
    expect(hand.view().pot).toBe(105)
    assertChipConservation(hand.view(), 2035)
  })

  it('reopens action for earlier bettor on cumulative short all-ins, while NOT reopening intermediate caller', () => {
    // 5 players reach flop; stacks tuned so after preflop limp (20 each), postflop stacks are:
    // p1: 1000, p2: 140, p3: 1000, p4: 210, p5: 1000
    const start: HandStart = {
      players: [
        { id: 'd', name: 'P5', seat: 0, stack: 1020 },
        { id: 'p1', name: 'P1', seat: 1, stack: 1020 },
        { id: 'p2', name: 'P2', seat: 2, stack: 160 },
        { id: 'p3', name: 'P3', seat: 3, stack: 1020 },
        { id: 'p4', name: 'P4', seat: 4, stack: 230 },
      ],
      dealer: 'd',
      smallBlind: 10,
      bigBlind: 20,
    }
    const hand = newHand(start)
    // Preflop: everyone limps to 20 -> flop starts with p1 (SB) first
    hand.act('p3', { type: 'call' })
    hand.act('p4', { type: 'call' })
    hand.act('d', { type: 'call' })
    hand.act('p1', { type: 'call' })
    hand.act('p2', { type: 'check' })

    expect(hand.view().street).toBe('flop')
    expect(hand.view().actor).toBe('p1')

    // Flop:
    // p1 bets 100 (full bet -> minRaiseIncrement = 100, p1 reopenThreshold = 200)
    hand.act('p1', { type: 'raise', to: 100 })
    // p2 goes all-in for 140 (+40 < 100)
    expect(hand.view('p2').legal).toEqual({ call: 100, min: 140, max: 140, canRaise: true })
    hand.act('p2', { type: 'raise', to: 140 })
    // p3 calls 140 (p3 reopenThreshold = 140 + 100 = 240)
    expect(hand.view('p3').legal).toEqual({ call: 140, min: 240, max: 1000, canRaise: true })
    hand.act('p3', { type: 'call' })
    // p4 goes all-in for 210 (+70 over 140, cumulative +110 over p1's 100 -> >= 100!)
    expect(hand.view('p4').legal).toEqual({ call: 140, min: 210, max: 210, canRaise: true })
    hand.act('p4', { type: 'raise', to: 210 })
    // d folds
    hand.act('d', { type: 'fold' })

    // Action returns to p1: cumulative increase 210 - 100 = 110 >= 100 -> REOPENED for p1!
    // Min raise is currentBet (210) + last full raise increment (100) = 310!
    expect(hand.view().actor).toBe('p1')
    expect(hand.view('p1').legal).toEqual({ call: 110, min: 310, max: 1000, canRaise: true })
    assertThrowsChineseUnchanged(hand, 'p1', { type: 'raise', to: 309 }, 'p1')

    // p1 just calls 110 (to 210)
    hand.act('p1', { type: 'call' })

    // Action returns to p3: p3 called at 140, only facing +70 < 100 -> NOT reopened for p3!
    expect(hand.view().actor).toBe('p3')
    expect(hand.view('p3').legal).toEqual({ call: 70, min: 310, max: 1000, canRaise: false })
    assertThrowsChineseUnchanged(hand, 'p3', { type: 'raise', to: 310 }, 'p3')

    // p3 calls 70 -> flop ends, turn dealt!
    hand.act('p3', { type: 'call' })
    expect(hand.view().street).toBe('turn')
    assertChipConservation(hand.view(), 1020 * 3 + 160 + 230)
  })
})

describe('Uncalled Bet Refunds, Side Pots, Dead Money, Split Pots & Odd Chips', () => {
  it('refunds uncalled bet on preflop walk and hides all hole cards when finished by folds', () => {
    const start: HandStart = {
      players: [
        { id: 'sb', name: '小盲', seat: 0, stack: 1000 },
        { id: 'bb', name: '大盲', seat: 1, stack: 1000 },
      ],
      dealer: 'sb',
      smallBlind: 10,
      bigBlind: 20,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['7s', '2d'],
        ['As', 'Ac'],
      ],
      flop: ['Kh', 'Qh', 'Jh'],
      turn: 'Th',
      river: '9h',
    })
    const hand = createHand(start, deck)
    hand.act('sb', { type: 'fold' })

    const spec = hand.view()
    expect(spec.street).toBe('finished')
    expect(spec.board).toEqual([])
    expect(spec.pot).toBe(20) // 10 uncalled refunded to BB; remaining pot 20 awarded to BB
    expect(spec.players.find((p) => p.id === 'bb')!.stack).toBe(1010)
    expect(spec.players.find((p) => p.id === 'sb')!.stack).toBe(990)
    expect(spec.awards).toEqual([
      { id: 'bb', amount: 20, reason: '主池 · 对手全部弃牌', best: [] },
    ])
    assertChipConservation(spec, 2000)

    // Privacy check: neither spectator nor SB sees BB's AA!
    expect(spec.players.every((p) => p.cards.length === 0)).toBe(true)
    const sbView = hand.view('sb')
    expect(sbView.players.find((p) => p.id === 'sb')!.cards).toEqual(['7s', '2d'])
    expect(sbView.players.find((p) => p.id === 'bb')!.cards).toEqual([])
    // Log must not contain hidden cards
    const fullLog = spec.log.join('\n')
    for (const c of ['7s', '2d', 'As', 'Ac'] as Card[]) {
      expect(fullLog).not.toContain(c)
      expect(fullLog).not.toContain(formatCard(c))
    }
  })

  it('refunds uncalled all-in overbet and clears allIn flag on the covering stack', () => {
    const start: HandStart = {
      players: [
        { id: 'deep', name: '深码', seat: 2, stack: 1000 },
        { id: 'short', name: '短码', seat: 7, stack: 300 },
      ],
      dealer: 'deep',
      smallBlind: 10,
      bigBlind: 20,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['Kd', 'Kc'], // deep (loses to AA)
        ['As', 'Ah'], // short (wins)
      ],
      flop: ['2c', '5d', '8h'],
      turn: 'Ts',
      river: 'Jc',
    })
    const hand = createHand(start, deck)
    hand.act('deep', { type: 'raise', to: 1000 }) // shoves 1000
    expect(hand.view('short').legal).toEqual({ call: 280, min: 300, max: 300, canRaise: false })
    hand.act('short', { type: 'call' }) // calls 280 all-in for 300

    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.pot).toBe(600) // 700 refunded to deep!
    expect(fin.players.find((p) => p.id === 'deep')!.stack).toBe(700)
    expect(fin.players.find((p) => p.id === 'deep')!.allIn).toBe(false)
    expect(fin.players.find((p) => p.id === 'short')!.stack).toBe(600)
    expect(fin.awards).toHaveLength(1)
    expect(fin.awards[0].id).toBe('short')
    expect(fin.awards[0].amount).toBe(600)
    assertChipConservation(fin, 1300)
  })

  it('settles 4-way multi-side-pot with dead money, A2345 wheel winner, and hides folded cards at showdown', () => {
    // Seats: 0 (d), 2 (sb), 5 (bb), 8 (utg)
    // Stacks: sb=100 (all-in, folded preflop? No, let utg fold after committing 50!)
    // Setup:
    // - sb: stack 100 (goes all-in 100, wins Main Pot with A2345 wheel!)
    // - utg: stack 1000 (raises to 50, later folds -> 50 dead money, cards MUST remain hidden!)
    // - bb: stack 250 (goes all-in 250, wins Side Pot 1 with Two Pair!)
    // - d: stack 500 (calls 250, loses to both, plus has 250 remaining stack)
    const start: HandStart = {
      players: [
        { id: 'd', name: '庄家', seat: 0, stack: 500 },
        { id: 'sb', name: '小盲', seat: 2, stack: 100 },
        { id: 'bb', name: '大盲', seat: 5, stack: 250 },
        { id: 'utg', name: '枪口', seat: 8, stack: 1000 },
      ],
      dealer: 'd',
      smallBlind: 10,
      bigBlind: 20,
    }
    const deck = rigDeal({
      // SB-first order: sb (seat 2), bb (seat 5), utg (seat 8), d (seat 0)
      holesFromSb: [
        ['As', '5d'], // sb: makes A-2-3-4-5 wheel straight!
        ['Kh', '9h'], // bb: makes Two Pair K, 9
        ['Qd', 'Qc'], // utg: folds! Cards must NEVER leak!
        ['Kc', '7c'], // d: One Pair K
      ],
      flop: ['2s', '3c', '4h'],
      turn: 'Ks',
      river: '9d',
    })

    const hand = createHand(start, deck)
    // Preflop: utg raises to 50, d calls 50, sb shoves 100, bb shoves 250, utg folds (50 dead!), d calls 250
    hand.act('utg', { type: 'raise', to: 50 })
    hand.act('d', { type: 'call' })
    hand.act('sb', { type: 'raise', to: 100 })
    hand.act('bb', { type: 'raise', to: 250 })
    hand.act('utg', { type: 'fold' })
    hand.act('d', { type: 'call' })

    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.board).toEqual(['2s', '3c', '4h', 'Ks', '9d'])

    // Commitments: utg=50 (folded), sb=100, bb=250, d=250 -> total pot = 650
    // Main Pot (0..100): 50 (utg) + 100 (sb) + 100 (bb) + 100 (d) = 350 -> eligible [sb, bb, d] -> sb wins with wheel!
    // Side Pot 1 (100..250): 150 (bb) + 150 (d) = 300 -> eligible [bb, d] -> bb wins with Two Pair!
    expect(fin.pot).toBe(650)
    expect(fin.awards).toHaveLength(2)

    expect(fin.awards[0]).toMatchObject({
      id: 'sb',
      amount: 350,
      best: ['5d', '4h', '3c', '2s', 'As'],
    })
    expect(fin.awards[0].reason).toContain('主池')
    expect(fin.awards[0].reason).toContain('顺子（5高）')

    expect(fin.awards[1]).toMatchObject({
      id: 'bb',
      amount: 300,
    })
    expect(fin.awards[1].reason).toContain('边池1')
    expect(fin.awards[1].reason).toContain('两对')
    expect(fin.awards[1].best).toHaveLength(5)

    expect(fin.players.find((p) => p.id === 'sb')!.stack).toBe(350)
    expect(fin.players.find((p) => p.id === 'bb')!.stack).toBe(300)
    expect(fin.players.find((p) => p.id === 'utg')!.stack).toBe(950)
    expect(fin.players.find((p) => p.id === 'd')!.stack).toBe(250)
    assertChipConservation(fin, 1850)

    // Privacy: folded utg's cards (Qd Qc) MUST NOT be shown to spectator, other players, or log!
    expect(fin.players.find((p) => p.id === 'utg')!.cards).toEqual([])
    expect(hand.view('d').players.find((p) => p.id === 'utg')!.cards).toEqual([])
    // utg can still see own folded cards
    expect(hand.view('utg').players.find((p) => p.id === 'utg')!.cards).toEqual(['Qd', 'Qc'])
    // Non-folded contenders ARE revealed to spectator
    expect(fin.players.find((p) => p.id === 'sb')!.cards).toEqual(['As', '5d'])
    expect(fin.players.find((p) => p.id === 'bb')!.cards).toEqual(['Kh', '9h'])
    expect(fin.players.find((p) => p.id === 'd')!.cards).toEqual(['Kc', '7c'])

    const fullLog = fin.log.join('\n')
    expect(fullLog).not.toContain('Qd')
    expect(fullLog).not.toContain('Qc')
    expect(fullLog).not.toContain('Q♦')
    expect(fullLog).not.toContain('Q♣')
  })

  it('splits odd chips clockwise from left of dealer on tied showdown', () => {
    // 3 players, sparse seats 1 (d), 4 (sb), 7 (bb)
    // sb folds after posting odd blind 11! d and bb chop on board straight -> pot = 11 + 22 + 22 = 55!
    // Left of dealer (seat 1) is seat 4 (sb, folded), then seat 7 (bb), then seat 1 (d).
    // So bb gets 28, d gets 27!
    const start: HandStart = {
      players: [
        { id: 'd', name: '庄家', seat: 1, stack: 500 },
        { id: 'sb', name: '小盲', seat: 4, stack: 500 },
        { id: 'bb', name: '大盲', seat: 7, stack: 500 },
      ],
      dealer: 'd',
      smallBlind: 11,
      bigBlind: 22,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['7c', '2d'], // sb folds
        ['3h', '4h'], // bb plays board
        ['5c', '6c'], // d plays board
      ],
      flop: ['As', 'Kd', 'Qc'],
      turn: 'Jh',
      river: 'Ts',
    })
    const hand = createHand(start, deck)
    hand.act('d', { type: 'call' }) // 22
    hand.act('sb', { type: 'fold' }) // 11 dead
    hand.act('bb', { type: 'check' })

    // Check down flop, turn, river
    for (let s = 0; s < 3; s++) {
      hand.act('bb', { type: 'check' })
      hand.act('d', { type: 'check' })
    }

    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.pot).toBe(55)
    expect(fin.awards).toEqual([
      {
        id: 'bb',
        amount: 28,
        reason: '主池 · 平分 · 顺子（A高）',
        best: ['As', 'Kd', 'Qc', 'Jh', 'Ts'],
      },
      {
        id: 'd',
        amount: 27,
        reason: '主池 · 平分 · 顺子（A高）',
        best: ['As', 'Kd', 'Qc', 'Jh', 'Ts'],
      },
    ])
    expect(fin.players.find((p) => p.id === 'bb')!.stack).toBe(506)
    expect(fin.players.find((p) => p.id === 'd')!.stack).toBe(505)
    expect(fin.players.find((p) => p.id === 'sb')!.stack).toBe(489)
    assertChipConservation(fin, 1500)
  })

  it('handles uncontested side pot alongside contested main pot (best: [] for side pot)', () => {
    // short all-in 50 preflop; p2 and p3 call 50 -> flop: p2 bets 100, p3 calls 100 -> turn: p2 bets 100, p3 folds!
    // Uncalled 100 on turn refunded to p2; side pot of 200 (flop bets) is uncontested for p2 (best: []);
    // main pot of 150 goes to showdown between short and p2!
    const start: HandStart = {
      players: [
        { id: 'p2', name: '甲', seat: 0, stack: 1000 },
        { id: 'p3', name: '乙', seat: 3, stack: 1000 },
        { id: 'short', name: '丙', seat: 6, stack: 50 },
      ],
      dealer: 'p2',
      smallBlind: 10,
      bigBlind: 20,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['7d', '2c'], // p3 (sb) folds on turn
        ['As', 'Ah'], // short (bb) wins main pot
        ['Ks', 'Kd'], // p2 (d) loses main pot, wins uncontested side pot
      ],
      flop: ['3c', '8d', 'Jh'],
      turn: '4s',
      river: '9c',
    })
    const hand = createHand(start, deck)
    // Preflop: p2 calls 20, p3 calls 10, short shoves 50, p2 calls 30, p3 calls 30
    hand.act('p2', { type: 'call' })
    hand.act('p3', { type: 'call' })
    hand.act('short', { type: 'raise', to: 50 })
    hand.act('p2', { type: 'call' })
    hand.act('p3', { type: 'call' })

    // Flop: p3 checks, p2 bets 100, p3 calls 100
    expect(hand.view().street).toBe('flop')
    hand.act('p3', { type: 'check' })
    hand.act('p2', { type: 'raise', to: 100 })
    hand.act('p3', { type: 'call' })

    // Turn: p3 checks, p2 bets 100, p3 folds -> p2's turn 100 refunded, river auto-dealt, showdown!
    expect(hand.view().street).toBe('turn')
    hand.act('p3', { type: 'check' })
    hand.act('p2', { type: 'raise', to: 100 })
    hand.act('p3', { type: 'fold' })

    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.board).toHaveLength(5)
    expect(fin.pot).toBe(350) // 150 main + 200 side
    expect(fin.awards).toHaveLength(2)
    expect(fin.awards[0]).toMatchObject({ id: 'short', amount: 150 })
    expect(fin.awards[0].best).toHaveLength(5)
    expect(fin.awards[1]).toEqual({
      id: 'p2',
      amount: 200,
      reason: '边池1 · 无人竞争',
      best: [],
    })
    expect(fin.players.find((p) => p.id === 'short')!.stack).toBe(150)
    expect(fin.players.find((p) => p.id === 'p2')!.stack).toBe(1050)
    expect(fin.players.find((p) => p.id === 'p3')!.stack).toBe(850)
    // Folded p3 cards remain hidden
    expect(fin.players.find((p) => p.id === 'p3')!.cards).toEqual([])
    assertChipConservation(fin, 2050)
  })

  it('handles postflop short all-in (< BB) not reopening, and cumulative postflop short all-ins reopening', () => {
    // 4 players reach flop with stacks: p1=1000, p2=10, p3=1000, p4=22
    const start: HandStart = {
      players: [
        { id: 'p4', name: 'P4', seat: 0, stack: 42 },
        { id: 'p1', name: 'P1', seat: 2, stack: 1020 },
        { id: 'p2', name: 'P2', seat: 5, stack: 30 },
        { id: 'p3', name: 'P3', seat: 7, stack: 1020 },
      ],
      dealer: 'p4',
      smallBlind: 10,
      bigBlind: 20,
    }

    // Branch 1: p4 folds -> only single short all-in of 10 (< BB=20) -> p1 is NOT reopened!
    const hand1 = newHand(start)
    hand1.act('p3', { type: 'call' })
    hand1.act('p4', { type: 'call' })
    hand1.act('p1', { type: 'call' })
    hand1.act('p2', { type: 'check' })

    expect(hand1.view().street).toBe('flop')
    hand1.act('p1', { type: 'check' })
    expect(hand1.view('p2').legal).toEqual({ call: 0, min: 10, max: 10, canRaise: true })
    hand1.act('p2', { type: 'raise', to: 10 }) // short all-in < BB (20)
    // p3 hasn't acted yet -> call=10, min=10+20=30, canRaise=true
    expect(hand1.view('p3').legal).toEqual({ call: 10, min: 30, max: 1000, canRaise: true })
    hand1.act('p3', { type: 'call' })
    hand1.act('p4', { type: 'fold' })
    // p1 checked at 0, facing only +10 < 20 -> NOT reopened!
    expect(hand1.view().actor).toBe('p1')
    expect(hand1.view('p1').legal).toEqual({ call: 10, min: 30, max: 1000, canRaise: false })
    assertThrowsChineseUnchanged(hand1, 'p1', { type: 'raise', to: 30 }, 'p1')
    hand1.act('p1', { type: 'call' })
    expect(hand1.view().street).toBe('turn')

    // Branch 2: p4 ALSO goes all-in for 22 (cumulative 10 + 12 = 22 >= 20) -> REOPENS p1, NOT p3!
    const hand2 = newHand(start)
    hand2.act('p3', { type: 'call' })
    hand2.act('p4', { type: 'call' })
    hand2.act('p1', { type: 'call' })
    hand2.act('p2', { type: 'check' })

    hand2.act('p1', { type: 'check' })
    hand2.act('p2', { type: 'raise', to: 10 })
    hand2.act('p3', { type: 'call' })
    expect(hand2.view('p4').legal).toEqual({ call: 10, min: 22, max: 22, canRaise: true })
    hand2.act('p4', { type: 'raise', to: 22 })

    // p1 checked at 0, facing cumulative 22 >= 20 -> REOPENED! Min raise = 22 + 20 = 42!
    expect(hand2.view().actor).toBe('p1')
    expect(hand2.view('p1').legal).toEqual({ call: 22, min: 42, max: 1000, canRaise: true })
    hand2.act('p1', { type: 'call' })

    // p3 called at 10, only facing +12 < 20 -> NOT reopened!
    expect(hand2.view().actor).toBe('p3')
    expect(hand2.view('p3').legal).toEqual({ call: 12, min: 42, max: 1000, canRaise: false })
    assertThrowsChineseUnchanged(hand2, 'p3', { type: 'raise', to: 42 }, 'p3')
    hand2.act('p3', { type: 'call' })
    expect(hand2.view().street).toBe('turn')
    assertChipConservation(hand2.view(), 42 + 1020 + 30 + 1020)
  })

  it('caps short all-in BB winnings against folded SB dead money and awards excess side pot to caller', () => {
    const start: HandStart = {
      players: [
        { id: 'btn', name: '庄家', seat: 0, stack: 1000 },
        { id: 'sb', name: '小盲', seat: 3, stack: 1000 },
        { id: 'bb', name: '大盲', seat: 6, stack: 5 },
      ],
      dealer: 'btn',
      smallBlind: 10,
      bigBlind: 20,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['7c', '2d'], // sb folds
        ['As', 'Ah'], // bb wins main pot
        ['Kc', 'Kd'], // btn loses main pot, wins uncontested side pot
      ],
      flop: ['3s', '8h', 'Jd'],
      turn: '4c',
      river: '9s',
    })
    const hand = createHand(start, deck)
    hand.act('btn', { type: 'raise', to: 40 })
    hand.act('sb', { type: 'fold' })

    const fin = hand.view()
    expect(fin.street).toBe('finished')
    // BTN bet 40 vs SB 10 & BB 5 -> 30 refunded to BTN -> committed: BTN=10, SB=10(folded), BB=5 -> pot=25
    // Main pot (0..5): 15 -> BB wins; Side pot 1 (5..10): 10 -> BTN uncontested
    expect(fin.pot).toBe(25)
    expect(fin.awards).toHaveLength(2)
    expect(fin.awards[0]).toMatchObject({ id: 'bb', amount: 15 })
    expect(fin.awards[1]).toEqual({ id: 'btn', amount: 10, reason: '边池1 · 无人竞争', best: [] })
    expect(fin.players.find((p) => p.id === 'bb')!.stack).toBe(15)
    expect(fin.players.find((p) => p.id === 'btn')!.stack).toBe(1000)
    expect(fin.players.find((p) => p.id === 'sb')!.stack).toBe(990)
    assertChipConservation(fin, 2005)
  })

  it('distributes 2 odd chips across 3 tied winners clockwise from left of dealer', () => {
    // 4 players on sparse seats: 1(d), 3(sb), 6(bb), 8(utg).
    // sb posts 11 and folds; utg, d, bb each put in 30 -> pot = 11 + 30*3 = 101!
    // Board is Royal Flush -> 3-way tie among [bb (seat 6), utg (seat 8), d (seat 1)]!
    // Left of dealer (seat 1): seat 3 (folded), seat 6 (bb -> +1 = 34), seat 8 (utg -> +1 = 34), seat 1 (d -> +0 = 33).
    const start: HandStart = {
      players: [
        { id: 'd', name: '庄家', seat: 1, stack: 500 },
        { id: 'sb', name: '小盲', seat: 3, stack: 500 },
        { id: 'bb', name: '大盲', seat: 6, stack: 500 },
        { id: 'utg', name: '枪口', seat: 8, stack: 500 },
      ],
      dealer: 'd',
      smallBlind: 11,
      bigBlind: 30,
    }
    const deck = rigDeal({
      holesFromSb: [
        ['2c', '7d'], // sb folds
        ['3c', '4c'], // bb
        ['5d', '6d'], // utg
        ['8h', '9h'], // d
      ],
      flop: ['As', 'Ks', 'Qs'],
      turn: 'Js',
      river: 'Ts',
    })
    const hand = createHand(start, deck)
    hand.act('utg', { type: 'call' })
    hand.act('d', { type: 'call' })
    hand.act('sb', { type: 'fold' })
    hand.act('bb', { type: 'check' })

    for (let s = 0; s < 3; s++) {
      hand.act('bb', { type: 'check' })
      hand.act('utg', { type: 'check' })
      hand.act('d', { type: 'check' })
    }

    const fin = hand.view()
    expect(fin.street).toBe('finished')
    expect(fin.pot).toBe(101)
    expect(fin.awards).toEqual([
      { id: 'bb', amount: 34, reason: '主池 · 平分 · 皇家同花顺', best: ['As', 'Ks', 'Qs', 'Js', 'Ts'] },
      { id: 'utg', amount: 34, reason: '主池 · 平分 · 皇家同花顺', best: ['As', 'Ks', 'Qs', 'Js', 'Ts'] },
      { id: 'd', amount: 33, reason: '主池 · 平分 · 皇家同花顺', best: ['As', 'Ks', 'Qs', 'Js', 'Ts'] },
    ])
    assertChipConservation(fin, 2000)
  })
})

describe('Deep-Clone Isolation & Illegal Action Atomicity', () => {
  it('returns deep-cloned HandView so external mutations cannot corrupt engine state', () => {
    const hand = newHand({
      players: [
        { id: 'a', name: '甲', seat: 0, stack: 1000 },
        { id: 'b', name: '乙', seat: 1, stack: 1000 },
      ],
      dealer: 'a',
      smallBlind: 10,
      bigBlind: 20,
    })

    const v1 = hand.view('a')
    v1.board.push('As')
    v1.players[0].stack = 999999
    v1.players[0].cards.push('Ah')
    v1.log.push('伪造日志')
    v1.awards.push({ id: 'a', amount: 999, reason: 'hack', best: ['As'] })
    v1.legal!.call = 0

    const v2 = hand.view('a')
    expect(v2.board).toEqual([])
    expect(v2.players[0].stack).toBe(990)
    expect(v2.players[0].cards).toHaveLength(2)
    expect(v2.log).not.toContain('伪造日志')
    expect(v2.awards).toEqual([])
    expect(v2.legal!.call).toBe(10)

    // Spectator & non-actor views never get legal or other players' cards
    expect(hand.view().legal).toBeNull()
    expect(hand.view('b').legal).toBeNull()
    expect(hand.view('b').players.find((p) => p.id === 'a')!.cards).toEqual([])
  })

  it('rejects all illegal actions with Chinese Error and zero state mutation', () => {
    const hand = newHand({
      players: [
        { id: 'a', name: '甲', seat: 0, stack: 500 },
        { id: 'b', name: '乙', seat: 1, stack: 500 },
      ],
      dealer: 'a',
      smallBlind: 10,
      bigBlind: 20,
    })

    // Wrong player, unknown player, check facing bet, under-raise, over-stack raise, float raise
    assertThrowsChineseUnchanged(hand, 'b', { type: 'check' }, 'a')
    assertThrowsChineseUnchanged(hand, 'ghost', { type: 'fold' }, 'a')
    assertThrowsChineseUnchanged(hand, 'a', { type: 'check' }, 'a')
    assertThrowsChineseUnchanged(hand, 'a', { type: 'raise', to: 30 }, 'a')
    assertThrowsChineseUnchanged(hand, 'a', { type: 'raise', to: 501 }, 'a')
    assertThrowsChineseUnchanged(hand, 'a', { type: 'raise', to: 40.5 }, 'a')
    assertThrowsChineseUnchanged(hand, 'a', { type: 'raise', to: Number.NaN }, 'a')
    assertThrowsChineseUnchanged(hand, 'a', { type: 'invalid' } as unknown as Action, 'a')

    // Valid call -> BB cannot call when facing 0
    hand.act('a', { type: 'call' })
    assertThrowsChineseUnchanged(hand, 'b', { type: 'call' }, 'b')

    // Finish hand by fold -> subsequent act throws Chinese error
    hand.act('b', { type: 'fold' })
    assertThrowsChineseUnchanged(hand, 'a', { type: 'check' }, 'a')
    assertThrowsChineseUnchanged(hand, 'b', { type: 'fold' }, 'b')
  })
})
