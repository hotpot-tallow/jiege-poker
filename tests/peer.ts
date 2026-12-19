import { io, type Socket } from 'socket.io-client'
import type { Command, RoomView, Session, ToClient, ToServer } from '../shared/protocol.js'

// Independent socket client with no access to the authoritative server state.
export class Peer {
  socket: Socket<ToClient, ToServer>
  state?: RoomView
  session?: Session

  constructor(endpoint: string, polling = false) {
    this.socket = io(endpoint, {
      autoConnect: false, forceNew: true, reconnection: false,
      transports: polling ? ['polling'] : ['websocket'],
      extraHeaders: { Origin: endpoint },
    })
    this.socket.on('state', view => { this.state = view })
  }

  connect() {
    return new Promise<void>((resolve, reject) => {
      this.socket.once('connect_error', reject)
      this.socket.once('connect', () => {
        this.socket.off('connect_error', reject)
        resolve()
      })
      this.socket.connect()
    })
  }

  async send(cmd: Command) {
    const reply = await this.socket.timeout(8000).emitWithAck('command', cmd)
    if (reply.ok && reply.session) this.session = reply.session
    return reply
  }

  async must(cmd: Command) {
    const reply = await this.send(cmd)
    if (!reply.ok) throw new Error(cmd.type + ' rejected: ' + reply.error)
    return reply
  }

  async until(matches: (view: RoomView) => boolean, ms = 7000): Promise<RoomView> {
    if (this.state && matches(this.state)) return this.state
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.socket.off('state', onState)
        reject(new Error('No matching room state received'))
      }, ms)
      const onState = (v: RoomView) => {
        if (!matches(v)) return
        clearTimeout(timeout)
        this.socket.off('state', onState)
        resolve(v)
      }
      this.socket.on('state', onState)
    })
  }
}
