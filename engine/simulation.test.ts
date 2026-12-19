import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import type { Action, Card, Entrant, HandStart, HandView } from '../shared/game.js'
import { formatCard } from './cards.js'
import { newHand } from './index.js'
import { buildPots, distributePot } from './pots.js'

const require = createRequire(import.meta.url)

interface SolverHand {
  name: string
  descr: string
  rank: number
}

interface PokerSolverModule {
  Hand: {
    solve(cards: string[]): SolverHand
    winners(hands: SolverHand[]): SolverHand[]
  }
}

const { Hand: SolverHandApi } = require('pokersolver') as PokerSolverModule

// Deterministic PRNG for reproducible fuzz testing
function makeRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1))
}

function pickRandomSeats(rng: () => number, count: number): number[] {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, count)
}

function assertNoHiddenCardInLog(log: readonly string[], hiddenCards: readonly Card[]): void {
  const joined = log.join('\n')
  for (const c of hiddenCards) {
    expect(joined).not.toContain(c)
    expect(joined).not.toContain(formatCard(c))
  }
}

function verifyViewInvariants(
  hand: ReturnType<typeof newHand>,
  initialStacks: Map<string, number>,
  initialTotal: number,
  privateHoles: Map<string, Card[]>,
): HandView {
  const spec = hand.view()
  expect(spec.legal).toBeNull()

  const stackSum = spec.players.reduce((s, p) => s + p.stack, 0)
  const committedSum = spec.players.reduce((s, p) => s + p.committed, 0)

  if (spec.street !== 'finished') {
    expect(stackSum + spec.pot).toBe(initialTotal)
    expect(committedSum).toBe(spec.pot)
    expect(spec.awards).toEqual([])
    expect(spec.actor).not.toBeNull()

    // Spectator sees ZERO hole cards
    for (const p of spec.players) {
      expect(p.cards).toEqual([])
      expect(p.stack).toBeGreaterThanOrEqual(0)
      expect(p.bet).toBeGreaterThanOrEqual(0)
      expect(p.committed).toBeGreaterThanOrEqual(p.bet)
      expect(p.stack + p.committed).toBe(initialStacks.get(p.id))
    }

    // No hole cards appear in log while in-hand
    assertNoHiddenCardInLog(spec.log, [...privateHoles.values()].flat())

    // Check every player's private view
    for (const p of spec.players) {
      const pv = hand.view(p.id)
      if (p.id === spec.actor) {
        expect(pv.legal).not.toBeNull()
        expect(pv.legal!.call).toBeGreaterThanOrEqual(0)
        expect(pv.legal!.call).toBeLessThanOrEqual(p.stack)
        expect(pv.legal!.min).toBeLessThanOrEqual(pv.legal!.max)
        expect(pv.legal!.max).toBe(p.bet + p.stack)
      } else {
        expect(pv.legal).toBeNull()
      }
      for (const q of pv.players) {
        if (q.id === p.id) {
          expect(q.cards).toEqual(privateHoles.get(p.id))
        } else {
          expect(q.cards).toEqual([])
        }
      }
    }
  } else {
    expect(stackSum).toBe(initialTotal)
    expect(committedSum).toBe(spec.pot)
    expect(spec.actor).toBeNull()
    expect(spec.legal).toBeNull()

    const awardSum = spec.awards.reduce((s, a) => s + a.amount, 0)
    expect(awardSum).toBe(spec.pot)

    for (const p of spec.players) {
      expect(p.bet).toBe(0)
      const won = spec.awards.filter((a) => a.id === p.id).reduce((s, a) => s + a.amount, 0)
      expect(p.stack).toBe(initialStacks.get(p.id)! - p.committed + won)
    }

    const remaining = spec.players.filter((p) => !p.folded)
    const isShowdown = remaining.length >= 2

    if (!isShowdown) {
      // Uncontested win: NO hole cards revealed to spectator or others, and none in log!
      expect(remaining).toHaveLength(1)
      expect(spec.awards).toHaveLength(1)
      expect(spec.awards[0].id).toBe(remaining[0].id)
      expect(spec.awards[0].best).toEqual([])
      for (const p of spec.players) {
        expect(p.cards).toEqual([])
      }
      assertNoHiddenCardInLog(spec.log, [...privateHoles.values()].flat())
      for (const p of spec.players) {
        const pv = hand.view(p.id)
        for (const q of pv.players) {
          expect(q.cards).toEqual(q.id === p.id ? privateHoles.get(p.id) : [])
        }
      }
    } else {
      // True showdown: 5 community cards, non-folded revealed, folded STILL hidden!
      expect(spec.board).toHaveLength(5)
      const foldedCards: Card[] = []
      const allDealt: Card[] = [...spec.board]

      for (const p of spec.players) {
        const trueHole = privateHoles.get(p.id)!
        allDealt.push(...trueHole)
        if (p.folded) {
          expect(p.cards).toEqual([])
          foldedCards.push(...trueHole)
        } else {
          expect(p.cards).toEqual(trueHole)
        }
      }
      expect(new Set(allDealt).size).toBe(spec.players.length * 2 + 5)
      assertNoHiddenCardInLog(spec.log, foldedCards)

      // Independent verification of side pots, showdown winners, odd chips, and best-5 with pokersolver
      const dealerIdx = spec.players.findIndex((p) => p.id === spec.dealer)
      const orderFromLeftOfDealer = Array.from(
        { length: spec.players.length },
        (_, offset) => spec.players[(dealerIdx + 1 + offset) % spec.players.length].id,
      )

      const pots = buildPots(spec.players)
      const expectedAwards: { id: string; amount: number; contested: boolean }[] = []

      for (const potSlice of pots) {
        if (potSlice.eligible.length === 1) {
          expectedAwards.push({ id: potSlice.eligible[0], amount: potSlice.amount, contested: false })
        } else {
          const solved = potSlice.eligible.map((id) => ({
            id,
            hand: SolverHandApi.solve([...spec.board, ...privateHoles.get(id)!]),
          }))
          const winHands = new Set(SolverHandApi.winners(solved.map((s) => s.hand)))
          const winIds = solved.filter((s) => winHands.has(s.hand)).map((s) => s.id)
          const payouts = distributePot(potSlice.amount, winIds, orderFromLeftOfDealer)
          for (const pay of payouts) {
            expectedAwards.push({ id: pay.id, amount: pay.amount, contested: true })
          }
        }
      }

      expect(spec.awards).toHaveLength(expectedAwards.length)
      for (let i = 0; i < expectedAwards.length; i++) {
        expect(spec.awards[i].id).toBe(expectedAwards[i].id)
        expect(spec.awards[i].amount).toBe(expectedAwards[i].amount)
        if (!expectedAwards[i].contested) {
          expect(spec.awards[i].best).toEqual([])
        } else {
          const best = spec.awards[i].best
          expect(best).toHaveLength(5)
          expect(new Set(best).size).toBe(5)
          const pool = new Set([...spec.board, ...privateHoles.get(expectedAwards[i].id)!])
          for (const c of best) {
            expect(pool.has(c)).toBe(true)
          }
          // Verify best-5 ties the winner's 7-card hand in pokersolver
          const sevenSolved = SolverHandApi.solve([...pool])
          const fiveSolved = SolverHandApi.solve(best)
          expect(SolverHandApi.winners([sevenSolved, fiveSolved])).toHaveLength(2)
        }
      }
    }
  }

  return spec
}

describe('Randomized Multi-Player Simulation (2-9 Players, Sparse Seats, Short Stacks)', () => {
  it('maintains all poker, privacy, conservation, and pokersolver invariants across 500 full random hands', () => {
    const rng = makeRng(20261219)
    let showdownCount = 0
    let foldWinCount = 0
    let multiPotShowdownCount = 0
    let splitPotCount = 0

    for (let h = 0; h < 500; h++) {
      const playerCount = 2 + (h % 8) // cycles 2..9 players thoroughly
      const seats = pickRandomSeats(rng, playerCount)
      const sb = [1, 5, 10, 15, 25][randInt(rng, 0, 4)]
      const bb = sb * 2

      // Deliberately mix ultra-short stacks (<= BB), medium stacks, and deep stacks
      const players: Entrant[] = seats.map((seat, i) => {
        const stackMode = rng()
        let stack: number
        if (stackMode < 0.22) {
          stack = randInt(rng, 1, bb * 2) // short/ultra-short blind & shove zone
        } else if (stackMode < 0.55) {
          stack = randInt(rng, bb * 2 + 1, bb * 12) // side-pot rich zone
        } else {
          stack = randInt(rng, bb * 12 + 1, bb * 60) // deeper stack
        }
        return {
          id: `p${i}`,
          name: `玩家${i}`,
          seat,
          stack,
        }
      })

      const dealer = players[randInt(rng, 0, playerCount - 1)].id
      const start: HandStart = { players, dealer, smallBlind: sb, bigBlind: bb }
      const initialStacks = new Map(players.map((p) => [p.id, p.stack]))
      const initialTotal = players.reduce((s, p) => s + p.stack, 0)

      const hand = newHand(start)

      // Capture each player's private hole cards from their own view at start
      const privateHoles = new Map<string, Card[]>()
      for (const p of players) {
        const pv = hand.view(p.id)
        const self = pv.players.find((x) => x.id === p.id)!
        expect(self.cards).toHaveLength(2)
        privateHoles.set(p.id, [...self.cards])
      }
      // Verify no duplicate hole cards across all players
      const allHoles = [...privateHoles.values()].flat()
      expect(new Set(allHoles).size).toBe(playerCount * 2)

      let steps = 0
      while (true) {
        const spec = verifyViewInvariants(hand, initialStacks, initialTotal, privateHoles)
        if (spec.street === 'finished') {
          const remaining = spec.players.filter((p) => !p.folded)
          if (remaining.length >= 2) {
            showdownCount++
            if (spec.awards.some((a) => a.reason.includes('边池'))) multiPotShowdownCount++
            if (spec.awards.some((a) => a.reason.includes('平分'))) splitPotCount++
          } else {
            foldWinCount++
          }
          break
        }

        steps++
        expect(steps).toBeLessThan(300) // guarantee termination

        const actor = spec.actor!
        const actorView = hand.view(actor)
        const legal = actorView.legal!

        // Periodically probe an illegal action and verify zero state mutation
        if (steps % 7 === 0) {
          const before = hand.view()
          const badAction: Action =
            legal.call > 0
              ? { type: 'check' }
              : { type: 'call' }
          expect(() => hand.act(actor, badAction)).toThrow(/[\u4e00-\u9fff]/)
          expect(hand.view()).toEqual(before)

          if (legal.canRaise && legal.min > 1) {
            expect(() => hand.act(actor, { type: 'raise', to: legal.min - 1 })).toThrow(
              /[\u4e00-\u9fff]/,
            )
            expect(hand.view()).toEqual(before)
          }
          if (!legal.canRaise) {
            expect(() => hand.act(actor, { type: 'raise', to: legal.max })).toThrow(
              /[\u4e00-\u9fff]/,
            )
            expect(hand.view()).toEqual(before)
          }
        }

        // Choose a random legal action with good mix of folds, calls/checks, raises, and shoves
        const roll = rng()
        let action: Action
        if (legal.call === 0) {
          if (roll < 0.04) {
            action = { type: 'fold' }
          } else if (roll < 0.62 || !legal.canRaise) {
            action = { type: 'check' }
          } else {
            const to =
              roll < 0.78
                ? legal.min
                : roll < 0.9
                  ? randInt(rng, legal.min, legal.max)
                  : legal.max
            action = { type: 'raise', to }
          }
        } else {
          if (roll < 0.24) {
            action = { type: 'fold' }
          } else if (roll < 0.74 || !legal.canRaise) {
            action = { type: 'call' }
          } else {
            const to =
              roll < 0.84
                ? legal.min
                : roll < 0.93
                  ? randInt(rng, legal.min, legal.max)
                  : legal.max
            action = { type: 'raise', to }
          }
        }

        hand.act(actor, action)
      }
    }

    // Confirm the fuzz run exercised diverse game outcomes meaningfully
    expect(showdownCount).toBeGreaterThan(50)
    expect(foldWinCount).toBeGreaterThan(30)
    expect(multiPotShowdownCount).toBeGreaterThan(20)
    expect(splitPotCount).toBeGreaterThanOrEqual(1)
  })
})
