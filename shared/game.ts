// No private engine state crosses the socket boundary.
export type Suit = 's' | 'h' | 'c' | 'd'
export type Card = `${'2'|'3'|'4'|'5'|'6'|'7'|'8'|'9'|'T'|'J'|'Q'|'K'|'A'}${Suit}`
export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'finished'
export type Action = { type: 'fold' | 'call' | 'check' } | { type: 'raise'; to: number }
export interface Legal {
  call: number // chips to add, capped at stack. 0 means check
  min: number // minimum total street bet, including a possible short all-in
  max: number // total street bet if all-in
  canRaise: boolean
}
export interface Entrant {
  id: string
  name: string
  seat: number // 0..8, clockwise
  stack: number
}
export interface HandPlayer extends Entrant {
  cards: Card[] // [] when hidden
  bet: number // current street
  committed: number // this hand
  folded: boolean
  allIn: boolean
  action: string // last action, in Chinese
}
export interface Award {
  id: string
  amount: number
  reason: string // Chinese, including pot and hand type if shown
  best: Card[] // [] for uncontested pots
}
export interface HandView {
  street: Street
  board: Card[]
  players: HandPlayer[]
  dealer: string // player IDs
  sb: string
  bb: string
  actor: string | null
  pot: number // total incl. current bets; final total after payout
  legal: Legal | null // only visible to current actor
  log: string[] // Chinese hand log. No hidden cards.
  awards: Award[]
}
export interface HandStart {
  players: Entrant[]
  dealer: string
  smallBlind: number
  bigBlind: number
}
// engine/index.ts implements newHand(start: HandStart): Hand
// act mutates the hand, throws Error in Chinese on illegal action, leaving it unchanged.
export interface Hand {
  act(playerId: string, action: Action): void
  // Server-only: leaving voluntarily folds a live hand, even out of turn.
  // A player who is already all-in retains showdown rights.
  withdraw(playerId: string): void
  view(viewerId?: string): HandView // no ID = spectator
}
