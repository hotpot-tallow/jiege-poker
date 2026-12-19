// Independent black-box checks. No engine internals, privileged deck or test flags.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { newHand } from '../engine/index.js'
import type { HandView, Action, Entrant } from '../shared/game.js'

type Ranked = { name: string }
const { Hand: Oracle } = createRequire(import.meta.url)('pokersolver') as {
  Hand: { solve(cards: string[]): Ranked; winners(ranks: Ranked[]): Ranked[] }
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const choose = (n: number) => Math.floor(Math.random() * n)
const rounds = Number(process.argv[2] ?? 10000)
assert(Number.isInteger(rounds) && rounds > 0)
let compared = 0
let multi = 0
let actions = 0
let departures = 0

// All live players reach showdown all-in, so every layer with multiple entrants
// must be awarded to the best eligible hand. For ties, count clockwise from
// the seat to the left of the button, even when seats are not contiguous.
function compareAllIn(original: Entrant[], v: HandView) {
  const ranks = new Map(v.players.map(p => [p.id, Oracle.solve([...p.cards, ...v.board])]))
  const expected = new Map(original.map(p => [p.id, 0]))
  const button = original.find(p => p.id === v.dealer)!.seat
  const distance = (p: Entrant) => (p.seat - button + 8) % 9
  let prev = 0
  for (const level of [...new Set(original.map(p => p.stack))].sort((a, b) => a - b)) {
    const eligible = original.filter(p => p.stack >= level)
    const size = eligible.length * (level - prev)
    const winners = Oracle.winners(eligible.map(p => ranks.get(p.id)!))
    const ordered = eligible.filter(p => winners.includes(ranks.get(p.id)!))
      .sort((a, b) => distance(a) - distance(b))
    ordered.forEach((p, i) => {
      const payout = Math.floor(size / ordered.length) + Number(i < size % ordered.length)
      expected.set(p.id, expected.get(p.id)! + payout)
    })
    prev = level
  }
  for (const p of v.players) {
    assert.equal(p.stack, expected.get(p.id),
      'Incorrect payout: ' + JSON.stringify({ original, v, expected: [...expected] }))
  }
  compared++
}

for (let i = 0; i < rounds; i++) {
  const allIn = i % 20 === 0
  const n = 2 + choose(8)
  const seats = Array.from({ length: 9 }, (_, seat) => seat)
  const players: Entrant[] = Array.from({ length: n }, (_, id) => ({
    id: 'id-' + id, name: '玩家' + id, seat: seats.splice(choose(seats.length), 1)[0],
    stack: allIn ? 100 + choose(2000) : choose(5) === 0 ? 1 + choose(25) : 20 + choose(4000),
  }))
  const hand = newHand({ players: structuredClone(players), dealer: players[choose(n)].id, smallBlind: 10, bigBlind: 20 })
  const total = sum(players.map(p => p.stack))
  let steps = 0
  for (;;) {
    const v = hand.view()
    assert(++steps < 300, 'Action loop did not terminate')
    assert(v.players.every(p => Number.isSafeInteger(p.stack) && p.stack >= 0))
    const stacks = sum(v.players.map(p => p.stack))
    const visibleCards = [...v.board, ...v.players.flatMap(p => p.cards)]
    assert.equal(new Set(visibleCards).size, visibleCards.length)
    assert.equal(v.legal, null)
    if (v.street === 'finished') {
      assert.equal(stacks, total)
      assert.equal(sum(v.awards.map(a => a.amount)), v.pot)
      assert.equal(v.actor, null)
      assert(v.players.every(p => !p.folded || !p.cards.length))
      if (v.awards.length > 1) multi++
      if (allIn) {
        assert(v.players.every(p => p.cards.length === 2 && !p.folded))
        assert.equal(v.board.length, 5)
        compareAllIn(players, v)
      }
      break
    }
    assert.equal(stacks + v.pot, total)
    assert(v.players.every(p => p.cards.length === 0))
    assert(v.actor && v.players.some(p => p.id === v.actor && !p.folded && p.stack > 0))
    if (!allIn && choose(20) === 0) {
      const live = v.players.filter(p => !p.folded && !p.allIn)
      const leaving = live[choose(live.length)]
      hand.withdraw(leaving.id)
      const after = hand.view()
      assert(after.players.find(p => p.id === leaving.id)?.folded)
      assert(after.awards.every(award => award.id !== leaving.id))
      departures++
      continue
    }
    const me = hand.view(v.actor)
    assert(me.players.every(p => p.cards.length === (p.id === v.actor ? 2 : 0)))
    const { call, min, max, canRaise } = me.legal!
    const chance = choose(100)
    let act: Action
    if (canRaise && (allIn || chance < 23)) {
      assert(min > 0 && min <= max)
      const to = allIn || chance < 8 ? max : chance < 15 ? min : min + choose(max - min + 1)
      act = { type: 'raise', to }
    } else if (!allIn && call > 0 && chance >= 78) {
      act = { type: 'fold' }
    } else {
      act = { type: call ? 'call' : 'check' }
    }
    hand.act(v.actor, act)
    actions++
  }
}
console.log({ rounds, actions, departures, compared, multipleAwards: multi })
