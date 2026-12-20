import type { Action, HandView } from './game.js'

export interface Settings {
  buyIn: number // integer 100..1000000, >= 10 * bigBlind
  smallBlind: number // integer 1..5000, big blind = 2x
  maxPlayers: number // 2..9
  seconds: number // 15, 30, 60, 90
}
export const defaults: Settings = { buyIn: 2000, smallBlind: 10, maxPlayers: 6, seconds: 30 }
export const reactions = ['👍', '😂', '😎', '👏', '🤔', '🐟', '🔥', '❤️'] as const
export const chatLength = 120
export const chatLimit = 50
export interface ChatMessage {
  id: number // increasing within this room
  from: string
  name: string
  seat: number | null
  text: string
  time: number
}
export interface Member {
  id: string
  name: string
  seat: number | null // null spectator
  stack: number // reflects live hand
  totalBuyIn: number
  online: boolean
}
export type Departed = Pick<Member, 'id' | 'name' | 'stack' | 'totalBuyIn'>
export interface RoomView {
  room: string // 6 digits
  me: string
  host: string
  settings: Settings
  members: Member[]
  departed: Departed[] // last settled balances including players who left
  handNo: number
  hand: HandView | null // null before first hand, finished hand remains until next
  turnId: string // unique per action; used to reject old or duplicate clicks
  deadline: number | null // server epoch ms
  serverTime: number
  inviteBase: string | null // public URL set by launcher; if null use location.origin
  history: { handNo: number; summary: string; log: string[] }[] // most recent first
}
export interface Session {
  room: string
  token: string // private resume credential, never in the invite
}
// Trimmed nickname 1..12 characters, password 4..32, unique nickname per room.
export type Command =
  | { type: 'create'; name: string; password: string; settings: Settings }
  | { type: 'join'; name: string; password: string; room: string; spectate: boolean }
  | { type: 'resume'; room: string; token: string }
  | { type: 'leave' }
  | { type: 'sit' } // spectator requests a seat
  | { type: 'start' } // host starts hand with online seated members with chips
  | { type: 'act'; turnId: string; action: Action }
  | { type: 'rebuy'; playerId: string } // host grants a new or additional buy-in between hands
  | { type: 'remove'; playerId: string } // host removes member between hands
  | { type: 'react'; emoji: string }
  | { type: 'chat'; text: string }
export type Reply = { ok: true; session?: Session } |
  { ok: false; error: string; retryable?: true; invalidSession?: true }
export type Invitation = { status: 'checking' | 'unavailable' } |
  { status: 'ready' | 'unverified'; url: string; fixed?: boolean; directUrl?: string }
export interface ToServer {
  command: (cmd: Command, ack: (reply: Reply) => void) => void
  sync: (ack: (ok: boolean) => void) => void
}
export interface ToClient {
  invitation: (info: Invitation) => void
  state: (state: RoomView) => void
  removed: (reason: string) => void
  reaction: (event: { id: string; emoji: string }) => void
  chat: (message: ChatMessage) => void
  chatHistory: (messages: ChatMessage[]) => void
}
