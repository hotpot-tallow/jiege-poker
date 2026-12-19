import { randomInt } from 'node:crypto'
import type { Card, Suit } from '../shared/game.js'

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const
export type Rank = (typeof RANKS)[number]

export const SUITS: readonly Suit[] = ['s', 'h', 'c', 'd']

export const RANK_VALUE: Record<Rank, number> = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
}

export const VALUE_LABEL: Record<number, string> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
}

export const SUIT_SYMBOL: Record<Suit, string> = {
  s: '♠',
  h: '♥',
  c: '♣',
  d: '♦',
}

export const FULL_DECK: readonly Card[] = RANKS.flatMap((r) =>
  SUITS.map((s) => `${r}${s}` as Card),
)

export function createShuffledDeck(): Card[] {
  const deck = [...FULL_DECK]
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1)
    const tmp = deck[i]
    deck[i] = deck[j]
    deck[j] = tmp
  }
  return deck
}

export function cardRankValue(card: Card): number {
  return RANK_VALUE[card[0] as Rank]
}

export function cardSuit(card: Card): Suit {
  return card[1] as Suit
}

export function formatCard(card: Card): string {
  const rank = card[0] === 'T' ? '10' : card[0]
  const suit = SUIT_SYMBOL[card[1] as Suit]
  return `${rank}${suit}`
}

export function formatCards(cards: readonly Card[]): string {
  return cards.map(formatCard).join(' ')
}
