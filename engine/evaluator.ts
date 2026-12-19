import type { Card } from '../shared/game.js'
import { VALUE_LABEL, cardRankValue, cardSuit } from './cards.js'

export const HandCategory = {
  HighCard: 0,
  OnePair: 1,
  TwoPair: 2,
  ThreeOfAKind: 3,
  Straight: 4,
  Flush: 5,
  FullHouse: 6,
  FourOfAKind: 7,
  StraightFlush: 8,
} as const

export interface EvalResult {
  score: number
  category: number
  name: string
  best: Card[]
}

function packScore(cat: number, k0 = 0, k1 = 0, k2 = 0, k3 = 0, k4 = 0): number {
  return (cat << 20) | (k0 << 16) | (k1 << 12) | (k2 << 8) | (k3 << 4) | k4
}

export function evaluate5(cards: readonly Card[]): EvalResult {
  if (cards.length !== 5) {
    throw new Error('5 张牌评估需要正好 5 张牌')
  }

  const entries = cards.map((card) => ({
    card,
    val: cardRankValue(card),
    suit: cardSuit(card),
  }))

  // Sort descending by rank value, then canonical suit order (s > h > c > d)
  const suitOrder = { s: 4, h: 3, c: 2, d: 1 } as const
  entries.sort((a, b) => b.val - a.val || suitOrder[b.suit] - suitOrder[a.suit])

  const isFlush =
    entries[0].suit === entries[1].suit &&
    entries[0].suit === entries[2].suit &&
    entries[0].suit === entries[3].suit &&
    entries[0].suit === entries[4].suit

  const counts = new Map<number, typeof entries>()
  for (const e of entries) {
    const bucket = counts.get(e.val)
    if (bucket) {
      bucket.push(e)
    } else {
      counts.set(e.val, [e])
    }
  }

  const groups = [...counts.entries()]
    .map(([val, items]) => ({ val, cnt: items.length, items }))
    .sort((a, b) => b.cnt - a.cnt || b.val - a.val)

  let isStraight = false
  let straightHigh = 0
  let straightOrdered = entries

  if (groups.length === 5) {
    const v0 = entries[0].val
    const v4 = entries[4].val
    if (v0 - v4 === 4) {
      isStraight = true
      straightHigh = v0
    } else if (
      entries[0].val === 14 &&
      entries[1].val === 5 &&
      entries[2].val === 4 &&
      entries[3].val === 3 &&
      entries[4].val === 2
    ) {
      // A-2-3-4-5 wheel straight
      isStraight = true
      straightHigh = 5
      straightOrdered = [entries[1], entries[2], entries[3], entries[4], entries[0]]
    }
  }

  if (isFlush && isStraight) {
    const name =
      straightHigh === 14 ? '皇家同花顺' : `同花顺（${VALUE_LABEL[straightHigh]}高）`
    return {
      score: packScore(HandCategory.StraightFlush, straightHigh),
      category: HandCategory.StraightFlush,
      name,
      best: straightOrdered.map((e) => e.card),
    }
  }

  if (groups[0].cnt === 4) {
    const q = groups[0].val
    const k = groups[1].val
    return {
      score: packScore(HandCategory.FourOfAKind, q, k),
      category: HandCategory.FourOfAKind,
      name: `四条（${VALUE_LABEL[q]}）`,
      best: [...groups[0].items, ...groups[1].items].map((e) => e.card),
    }
  }

  if (groups[0].cnt === 3 && groups[1].cnt === 2) {
    const t = groups[0].val
    const p = groups[1].val
    return {
      score: packScore(HandCategory.FullHouse, t, p),
      category: HandCategory.FullHouse,
      name: `葫芦（${VALUE_LABEL[t]}带${VALUE_LABEL[p]}）`,
      best: [...groups[0].items, ...groups[1].items].map((e) => e.card),
    }
  }

  if (isFlush) {
    return {
      score: packScore(
        HandCategory.Flush,
        entries[0].val,
        entries[1].val,
        entries[2].val,
        entries[3].val,
        entries[4].val,
      ),
      category: HandCategory.Flush,
      name: `同花（${VALUE_LABEL[entries[0].val]}高）`,
      best: entries.map((e) => e.card),
    }
  }

  if (isStraight) {
    return {
      score: packScore(HandCategory.Straight, straightHigh),
      category: HandCategory.Straight,
      name: `顺子（${VALUE_LABEL[straightHigh]}高）`,
      best: straightOrdered.map((e) => e.card),
    }
  }

  if (groups[0].cnt === 3) {
    const t = groups[0].val
    const k1 = groups[1].val
    const k2 = groups[2].val
    return {
      score: packScore(HandCategory.ThreeOfAKind, t, k1, k2),
      category: HandCategory.ThreeOfAKind,
      name: `三条（${VALUE_LABEL[t]}）`,
      best: [...groups[0].items, ...groups[1].items, ...groups[2].items].map((e) => e.card),
    }
  }

  if (groups[0].cnt === 2 && groups[1].cnt === 2) {
    const p1 = groups[0].val
    const p2 = groups[1].val
    const k = groups[2].val
    return {
      score: packScore(HandCategory.TwoPair, p1, p2, k),
      category: HandCategory.TwoPair,
      name: `两对（${VALUE_LABEL[p1]}、${VALUE_LABEL[p2]}）`,
      best: [...groups[0].items, ...groups[1].items, ...groups[2].items].map((e) => e.card),
    }
  }

  if (groups[0].cnt === 2) {
    const p = groups[0].val
    const k1 = groups[1].val
    const k2 = groups[2].val
    const k3 = groups[3].val
    return {
      score: packScore(HandCategory.OnePair, p, k1, k2, k3),
      category: HandCategory.OnePair,
      name: `一对（${VALUE_LABEL[p]}）`,
      best: [
        ...groups[0].items,
        ...groups[1].items,
        ...groups[2].items,
        ...groups[3].items,
      ].map((e) => e.card),
    }
  }

  return {
    score: packScore(
      HandCategory.HighCard,
      entries[0].val,
      entries[1].val,
      entries[2].val,
      entries[3].val,
      entries[4].val,
    ),
    category: HandCategory.HighCard,
    name: `高牌（${VALUE_LABEL[entries[0].val]}）`,
    best: entries.map((e) => e.card),
  }
}

export function evaluateBestHand(cards: readonly Card[]): EvalResult {
  const n = cards.length
  if (n < 5 || n > 7) {
    throw new Error('牌型评估需要 5 到 7 张牌')
  }
  if (n === 5) {
    return evaluate5(cards)
  }

  let best: EvalResult | null = null
  const combo: Card[] = [cards[0], cards[1], cards[2], cards[3], cards[4]]

  for (let a = 0; a < n - 4; a++) {
    combo[0] = cards[a]
    for (let b = a + 1; b < n - 3; b++) {
      combo[1] = cards[b]
      for (let c = b + 1; c < n - 2; c++) {
        combo[2] = cards[c]
        for (let d = c + 1; d < n - 1; d++) {
          combo[3] = cards[d]
          for (let e = d + 1; e < n; e++) {
            combo[4] = cards[e]
            const res = evaluate5(combo)
            if (!best || res.score > best.score) {
              best = res
            }
          }
        }
      }
    }
  }

  return best!
}
