import type { Hand, HandStart } from '../shared/game.js'
import { createHand } from './hand.js'

export function newHand(start: HandStart): Hand {
  return createHand(start)
}
