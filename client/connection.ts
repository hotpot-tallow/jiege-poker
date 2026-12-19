import { useCallback, useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import type { Command, Invitation, RoomView, Session, ToClient, ToServer } from '../shared/protocol'

export type Send = (command: Command) => Promise<boolean>
export type Connection = ReturnType<typeof useConnection>
type Status = 'connecting' | 'online' | 'retry' | 'resuming'
export const connectionText: Record<Status,string> = {
  connecting:'连接中', online:'已连接', retry:'正在重连', resuming:'恢复牌局中',
}
type Bubble = { id: string; emoji: string; serial: number }
const storageKey = 'jiege.seat'
export const linkedRoom = () => new URL(location.href).searchParams.get('room') || ''
export function setRoomURL(room?: string) {
  const url = new URL(location.href)
  url.search = ''
  url.hash = ''
  if (room) url.searchParams.set('room', room)
  history.replaceState(null, '', url)
}

function savedSession(): Session | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
    if (saved && saved.room === linkedRoom() && typeof saved.token === 'string') return saved
  } catch { /* Session storage may be unavailable in private browsing. */ }
  return null
}

// A duplicated tab inherits a copy of sessionStorage. Give the new tab an
// independent seat if the original still owns this tab's random identifier.
function checkDuplicate(onReady: (duplicate:boolean) => void) {
  if (!('BroadcastChannel' in window)) {
    onReady(false)
    return
  }
  let id: string
  try {
    id = sessionStorage.getItem('jiege.tab') || String(Math.random())
    sessionStorage.setItem('jiege.tab', id)
  } catch { onReady(false); return }
  const channel = new BroadcastChannel('jiege.tabs')
  let waiting = !!savedSession()
  channel.onmessage = ({data}) => {
    if (data.id !== id) return
    if (data.type === 'probe' && !waiting) channel.postMessage({type:'taken', id})
    if (data.type === 'taken' && waiting) {
      waiting = false
      id = String(Math.random())
      sessionStorage.setItem('jiege.tab', id)
      onReady(true)
    }
  }
  if (waiting) channel.postMessage({type:'probe', id})
  else onReady(false)
  const timer = window.setTimeout(() => {
    if (waiting) { waiting = false; onReady(false) }
  }, 130)
  return () => { window.clearTimeout(timer); channel.close() }
}

export function useConnection() {
  const [view, setView] = useState<RoomView | null>(null)
  const [invitation, setInvitation] = useState<Invitation>()
  const [status, setStatus] = useState<Status>('connecting')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [bubble, setBubble] = useState<Bubble>()
  const session = useRef(savedSession())
  const transport = useRef<Socket<ToClient, ToServer> | null>(null)
  const inFlight = useRef(false)
  const serial = useRef(0)
  const noticeTimer = useRef<number>(0)
  const notify = useCallback((message:string) => {
    window.clearTimeout(noticeTimer.current)
    setNotice(message)
    if (message) noticeTimer.current = window.setTimeout(() => setNotice(''), 4800)
  }, [])

  const save = useCallback((data: Session | null) => {
    session.current = data
    try {
      if (data) sessionStorage.setItem(storageKey, JSON.stringify(data))
      else sessionStorage.removeItem(storageKey)
    } catch { if (data) notify('浏览器未允许保存会话，刷新后可能无法恢复座位') }
    setRoomURL(data?.room)
    if (!data) { setView(null); setBubble(undefined) }
  }, [notify])

  const send: Send = useCallback(async (command: Command) => {
    const socket = transport.current
    if (!socket?.connected) { notify('连接恢复后再试'); return false }
    if (inFlight.current) return false
    inFlight.current = true
    setBusy(true)
    notify('')
    const generation = serial.current
    try {
      let reply = await socket.timeout(10000).emitWithAck('command', command)
      // Players reaching us through the same tunnel can share an entry limit.
      // A temporary refusal must not erase the tab's only seat credential.
      while (command.type === 'resume' && !reply.ok && reply.retryable) {
        if (generation !== serial.current) return false
        await new Promise(resolve => window.setTimeout(resolve, 750 + Math.random() * 1250))
        if (generation !== serial.current || !socket.connected) return false
        reply = await socket.timeout(10000).emitWithAck('command', command)
      }
      if (generation !== serial.current) return false
      if (!reply.ok) {
        if (command.type === 'resume') save(null)
        notify(reply.error)
        return false
      }
      if (reply.session) save(reply.session)
      if (command.type === 'leave') save(null)
      return true
    } catch {
      if (generation === serial.current) {
        notify('网络超时，正在重新连接')
        socket.disconnect().connect()
      }
      return false
    } finally {
      if (generation === serial.current) {
        setBusy(false)
        inFlight.current = false
        if (command.type === 'resume') setStatus('online')
      }
    }
  }, [save, notify])

  useEffect(() => {
    const socket: Socket<ToClient,ToServer> = io({ autoConnect:false })
    transport.current = socket
    const reset = () => {
      serial.current++
      inFlight.current = false
      setBusy(false)
    }
    socket.on('connect', () => {
      if (session.current) {
        setStatus('resuming')
        void send({type:'resume', ...session.current})
      } else setStatus('online')
    })
    socket.on('connect_error', () => setStatus('retry'))
    socket.on('disconnect', reason => {
      reset()
      setStatus('retry')
      if (reason === 'io server disconnect') socket.connect()
    })
    socket.on('state', setView)
    socket.on('invitation', setInvitation)
    socket.on('removed', reason => {
      reset()
      save(null)
      setStatus('online')
      notify(reason)
    })
    let reactionId = 0
    socket.on('reaction', event => setBubble({...event, serial:++reactionId}))
    const close = checkDuplicate(duplicate => {
      if (duplicate) {
        session.current = null
        sessionStorage.removeItem(storageKey)
      }
      socket.connect()
    })
    const offline = () => socket.disconnect()
    const online = (e:PageTransitionEvent) => { if (e.persisted) socket.connect() }
    window.addEventListener('pagehide', offline)
    window.addEventListener('pageshow', online)
    return () => {
      serial.current++
      window.removeEventListener('pagehide', offline)
      window.removeEventListener('pageshow', online)
      close?.()
      socket.removeAllListeners()
      socket.disconnect()
      window.clearTimeout(noticeTimer.current)
    }
  }, [send, save, notify])

  return {view, invitation, status, busy:busy || status !== 'online', notice, notify, send, bubble, restoring: !view && !!session.current}
}

let audio: AudioContext | undefined
export function useSound() {
  const [sound, setSound] = useState(false)
  const play = useCallback((frequency:number, delay=0, length=.16) => {
    if (!audio || audio.state !== 'running') return
    const start = audio.currentTime + delay, osc = audio.createOscillator(), gain = audio.createGain()
    osc.frequency.value = frequency
    gain.gain.setValueAtTime(.0001, start)
    gain.gain.exponentialRampToValueAtTime(.06, start + .008)
    gain.gain.exponentialRampToValueAtTime(.0001, start + length)
    osc.connect(gain).connect(audio.destination)
    osc.start(start)
    osc.stop(start+length)
  }, [])
  return {
    sound,
    toggle: async () => {
      if (sound) { setSound(false); return }
      audio ??= new AudioContext()
      await audio.resume()
      setSound(true)
      play(780)
    },
    play: sound ? play : undefined,
  }
}
export type Sound = ReturnType<typeof useSound>
