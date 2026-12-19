import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import type { Card } from '../shared/game.js'
import { FULL_DECK, createShuffledDeck } from './cards.js'
import { HandCategory, evaluate5, evaluateBestHand } from './evaluator.js'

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

describe('Hand Evaluator (5-card & 7-card)', () => {
  it('counts all 2,598,960 five-card combinations and 7,462 distinct ranks', () => {
    const deck = FULL_DECK
    const counts = Array(9).fill(0)
    const scores = new Set<number>()
    for (let a = 0; a < 48; a++)
      for (let b = a + 1; b < 49; b++)
        for (let c = b + 1; c < 50; c++)
          for (let d = c + 1; d < 51; d++)
            for (let e = d + 1; e < 52; e++) {
              const hand = evaluate5([deck[a], deck[b], deck[c], deck[d], deck[e]])
              counts[hand.category]++
              scores.add(hand.score)
            }
    // Categories are ordered from high card to straight flush, including royals.
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40])
    expect(scores.size).toBe(7462)
  }, 30000)

  it('ranks all 10 standard hand categories in strict descending order', () => {
    const ordered: { cards: Card[]; category: number; labelIncludes: string }[] = [
      { cards: ['As', 'Ks', 'Qs', 'Js', 'Ts'], category: HandCategory.StraightFlush, labelIncludes: '皇家同花顺' },
      { cards: ['9h', '8h', '7h', '6h', '5h'], category: HandCategory.StraightFlush, labelIncludes: '同花顺' },
      { cards: ['5d', '4d', '3d', '2d', 'Ad'], category: HandCategory.StraightFlush, labelIncludes: '同花顺（5高）' },
      { cards: ['Ac', 'Ad', 'Ah', 'As', 'Kd'], category: HandCategory.FourOfAKind, labelIncludes: '四条' },
      { cards: ['Ks', 'Kh', 'Kd', 'Qc', 'Qs'], category: HandCategory.FullHouse, labelIncludes: '葫芦' },
      { cards: ['As', 'Js', '8s', '4s', '2s'], category: HandCategory.Flush, labelIncludes: '同花' },
      { cards: ['As', 'Kd', 'Qc', 'Jh', 'Ts'], category: HandCategory.Straight, labelIncludes: '顺子（A高）' },
      { cards: ['6c', '5d', '4h', '3s', '2c'], category: HandCategory.Straight, labelIncludes: '顺子（6高）' },
      { cards: ['5c', '4d', '3h', '2s', 'Ac'], category: HandCategory.Straight, labelIncludes: '顺子（5高）' },
      { cards: ['Qh', 'Qd', 'Qc', 'As', '9s'], category: HandCategory.ThreeOfAKind, labelIncludes: '三条' },
      { cards: ['Jh', 'Jd', '8c', '8s', 'As'], category: HandCategory.TwoPair, labelIncludes: '两对' },
      { cards: ['Th', 'Td', 'Ac', 'Ks', '2d'], category: HandCategory.OnePair, labelIncludes: '一对' },
      { cards: ['Ah', 'Kd', '9c', '6s', '3d'], category: HandCategory.HighCard, labelIncludes: '高牌' },
    ]

    const results = ordered.map((item) => evaluate5(item.cards))
    for (let i = 0; i < results.length; i++) {
      expect(results[i].category).toBe(ordered[i].category)
      expect(results[i].name).toContain(ordered[i].labelIncludes)
      expect(results[i].best).toHaveLength(5)
      if (i > 0) {
        expect(results[i - 1].score).toBeGreaterThan(results[i].score)
      }
    }
  })

  it('handles A2345 wheel straight and steel wheel correctly against 6-high and trips', () => {
    const wheel = evaluateBestHand(['As', '2d', '3c', '4h', '5s', 'Kc', 'Qd'])
    const sixHigh = evaluateBestHand(['6s', '2d', '3c', '4h', '5s', 'Kc', 'Qd'])
    const tripsAces = evaluateBestHand(['As', 'Ad', 'Ac', 'Kh', 'Qs', '8c', '2d'])

    expect(wheel.category).toBe(HandCategory.Straight)
    expect(wheel.name).toBe('顺子（5高）')
    expect(wheel.best).toEqual(['5s', '4h', '3c', '2d', 'As'])
    expect(wheel.score).toBeGreaterThan(tripsAces.score)
    expect(sixHigh.score).toBeGreaterThan(wheel.score)

    // 6-card straight flush containing A-2-3-4-5-6 must select 6-high over 5-high
    const sixSteel = evaluateBestHand(['As', '2s', '3s', '4s', '5s', '6s', 'Kd'])
    expect(sixSteel.category).toBe(HandCategory.StraightFlush)
    expect(sixSteel.name).toBe('同花顺（6高）')
    expect(sixSteel.best).toEqual(['6s', '5s', '4s', '3s', '2s'])
  })

  it('selects optimal 5 of 7 cards in tricky multi-combination boards', () => {
    // Two sets of trips -> higher trips + lower pair
    const doubleTrips = evaluateBestHand(['Ks', 'Kh', 'Kd', 'Qs', 'Qh', 'Qd', 'As'])
    expect(doubleTrips.category).toBe(HandCategory.FullHouse)
    expect(doubleTrips.name).toBe('葫芦（K带Q）')
    expect(doubleTrips.best).toHaveLength(5)

    // Counterfeited two pair on board + Ace kicker
    const board: Card[] = ['Ks', 'Kd', '9h', '9c', '2s']
    const p1 = evaluateBestHand([...board, 'As', '3d']) // KK99 + A
    const p2 = evaluateBestHand([...board, '8h', '8d']) // KK99 + 8 (88 counterfeited!)
    const p3 = evaluateBestHand([...board, 'Qh', 'Qd']) // KKQQ + 9
    expect(p3.score).toBeGreaterThan(p1.score)
    expect(p1.score).toBeGreaterThan(p2.score)
    expect(p2.best.map((c) => c[0])).toEqual(['K', 'K', '9', '9', '8'])

    // Board play tie: both players share identical 5-card board straight
    const straightBoard: Card[] = ['As', 'Kd', 'Qc', 'Jh', 'Ts']
    const b1 = evaluateBestHand([...straightBoard, '2c', '3d'])
    const b2 = evaluateBestHand([...straightBoard, 'Ah', '4s'])
    expect(b1.score).toBe(b2.score)
    expect(b1.best).toEqual(straightBoard)
    expect(b2.best).toEqual(straightBoard)

    // Flush beats straight in the same 7 cards
    const flushAndStraight = evaluateBestHand(['As', 'Ks', 'Qs', 'Js', '9s', 'Td', '2c'])
    expect(flushAndStraight.category).toBe(HandCategory.Flush)
    expect(flushAndStraight.best).toEqual(['As', 'Ks', 'Qs', 'Js', '9s'])
  })

  it('matches pokersolver across 5,000 random 7-card multi-player matchups', () => {
    const MATCHUPS = 5000

    for (let i = 0; i < MATCHUPS; i++) {
      const deck = createShuffledDeck()
      const board = deck.slice(0, 5)
      const numPlayers = 2 + (i % 4) // 2..5 players
      const hands: Card[][] = []
      for (let p = 0; p < numPlayers; p++) {
        hands.push([...board, deck[5 + p * 2], deck[6 + p * 2]])
      }

      const ourEvals = hands.map((cards) => evaluateBestHand(cards))
      const ourMax = Math.max(...ourEvals.map((e) => e.score))
      const ourWinnerIndices = ourEvals
        .map((e, idx) => (e.score === ourMax ? idx : -1))
        .filter((idx) => idx >= 0)

      // Validate that best 5 cards are a unique subset of the 7 cards and re-evaluate to the same score
      for (let p = 0; p < numPlayers; p++) {
        const pool = new Set(hands[p])
        expect(ourEvals[p].best).toHaveLength(5)
        expect(new Set(ourEvals[p].best).size).toBe(5)
        for (const c of ourEvals[p].best) {
          expect(pool.has(c)).toBe(true)
        }
        expect(evaluate5(ourEvals[p].best).score).toBe(ourEvals[p].score)
      }

      const solverHands = hands.map((cards) => SolverHandApi.solve(cards))
      const solverWinners = new Set(SolverHandApi.winners(solverHands))
      const solverWinnerIndices = solverHands
        .map((h, idx) => (solverWinners.has(h) ? idx : -1))
        .filter((idx) => idx >= 0)

      expect(ourWinnerIndices).toEqual(solverWinnerIndices)
    }
  })

  it('matches pokersolver on targeted rare & edge-case hands (wheels, quads, flushes, splits)', () => {
    // Construct biased sub-decks that heavily generate flushes, straights, wheels, full houses, quads
    const lowCards = FULL_DECK.filter((c) => ['A', '2', '3', '4', '5', '6', '7'].includes(c[0]))
    const twoSuitCards = FULL_DECK.filter((c) => c[1] === 's' || c[1] === 'h')
    const narrowRanks = FULL_DECK.filter((c) => ['A', 'K', 'Q', 'J', 'T'].includes(c[0]))

    const pools = [lowCards, twoSuitCards, narrowRanks]
    for (const pool of pools) {
      for (let trial = 0; trial < 500; trial++) {
        // Fisher-Yates copy
        const copy = [...pool]
        for (let i = copy.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[copy[i], copy[j]] = [copy[j], copy[i]]
        }
        const board = copy.slice(0, 5)
        const hands = [
          [...board, copy[5], copy[6]],
          [...board, copy[7], copy[8]],
          [...board, copy[9], copy[10]],
        ]

        const ourEvals = hands.map((h) => evaluateBestHand(h))
        const ourMax = Math.max(...ourEvals.map((e) => e.score))
        const ourWinners = ourEvals
          .map((e, idx) => (e.score === ourMax ? idx : -1))
          .filter((idx) => idx >= 0)

        const solverHands = hands.map((h) => SolverHandApi.solve(h))
        const solverWinSet = new Set(SolverHandApi.winners(solverHands))
        const solverWinners = solverHands
          .map((h, idx) => (solverWinSet.has(h) ? idx : -1))
          .filter((idx) => idx >= 0)

        expect(ourWinners).toEqual(solverWinners)
      }
    }
  })
})
