import { z } from 'zod'
import { chatLength, reactions } from '../shared/protocol.js'

const invalidText = /[\p{Cc}\p{Cs}\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]/u
const message = z.string().max(2 * chatLength).trim().normalize().refine(value =>
  /[^\s\p{Cf}]/u.test(value) && [...value].length <= chatLength && !invalidText.test(value),
)
const name = z.string().max(128).trim().normalize().refine(value =>
  value.length > 0 && [...value].length <= 12 && !invalidText.test(value),
)
const password = z.string().max(64).refine(value => {
  const length = [...value].length
  return length >= 4 && length <= 32 && !invalidText.test(value)
})
const room = z.string().length(6).regex(/^[0-9]+$/)
const token = z.string().length(43).regex(/^[A-Za-z0-9_-]+$/)

const settings = z.strictObject({
  buyIn: z.number().int().min(100).max(1_000_000),
  smallBlind: z.number().int().min(1).max(5_000),
  maxPlayers: z.number().int().min(2).max(9),
  seconds: z.literal([15, 30, 60, 90]),
}).refine(value => value.buyIn >= 20 * value.smallBlind)

const action = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal(['fold', 'call', 'check']) }),
  z.strictObject({ type: z.literal('raise'), to: z.number().int().positive() }),
])

export const commandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('create'), name, password, settings }),
  z.strictObject({ type: z.literal('join'), name, password, room, spectate: z.boolean() }),
  z.strictObject({ type: z.literal('resume'), room, token }),
  z.strictObject({ type: z.literal(['leave', 'sit', 'start']) }),
  z.strictObject({ type: z.literal('act'), turnId: z.uuid(), action }),
  z.strictObject({ type: z.literal(['rebuy', 'remove']), playerId: z.uuid() }),
  z.strictObject({ type: z.literal('react'), emoji: z.enum(reactions) }),
  z.strictObject({ type: z.literal('chat'), text: message }),
])
