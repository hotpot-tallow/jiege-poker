import type { Server } from 'socket.io'
import { newHand } from '../engine/index.js'
import type { ToClient, ToServer } from '../shared/protocol.js'
import { attachRoomHandlers, type RoomOptions } from './rooms.js'

export function attachRooms(io: Server<ToServer, ToClient>, options: RoomOptions): () => void {
  return attachRoomHandlers(io, options, newHand)
}
