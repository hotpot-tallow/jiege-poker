import { useCallback, useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import { chatLimit, type ChatMessage, type Command, type Invitation, type RoomView, type Session, type ToClient, type ToServer } from '../shared/protocol'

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

// The public nonce identifies one local seat copy. Never broadcast the token.
type LocalSession = Session & { nonce: string }
function savedSession(): LocalSession | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
    if (saved && saved.room === linkedRoom() && /^\d{6}$/.test(saved.room) &&
        typeof saved.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(saved.token)) {
      return { room: saved.room, token: saved.token, nonce: saved.nonce || crypto.randomUUID() }
    }
  } catch { /* Session storage may be unavailable in private browsing. */ }
  return null
}

// A copied lobby owns no seat. Only the same active seat can veto a resume.
function checkDuplicate(current: () => LocalSession | null, onReady: (duplicate:boolean) => void) {
  if (!('BroadcastChannel' in window)) {
    onReady(false)
    return
  }
  const channel = new BroadcastChannel('jiege.tabs')
  const initial = current()
  let waiting = !!initial
  channel.onmessage = ({data}) => {
    const id = current()?.nonce
    if (!id || data?.id !== id) return
    if (data.type === 'probe' && !waiting) channel.postMessage({type:'taken', id})
    if (data.type === 'taken' && waiting) {
      waiting = false
      onReady(true)
    }
  }
  if (initial) channel.postMessage({type:'probe', id:initial.nonce})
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
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [initialSession] = useState(savedSession)
  const session = useRef(initialSession)
  const transport = useRef<Socket<ToClient, ToServer> | null>(null)
  const inFlight = useRef(false)
  const serial = useRef(0)
  const noticeTimer = useRef<number>(0)
  const notify = useCallback((message:string) => {
    window.clearTimeout(noticeTimer.current)
    setNotice(message)
    if (message) noticeTimer.current = window.setTimeout(() => setNotice(''), 4800)
  }, [])

  const save = useCallback((data: Session | null, keepRoom = false) => {
    session.current = data && {
      ...data, nonce: session.current?.token === data.token ? session.current.nonce : crypto.randomUUID(),
    }
    try {
      if (data) sessionStorage.setItem(storageKey, JSON.stringify(session.current))
      else sessionStorage.removeItem(storageKey)
    } catch { if (data) notify('浏览器未允许保存会话，刷新后可能无法恢复座位') }
    if (!keepRoom) setRoomURL(data?.room)
    if (!data) { setView(null); setBubble(undefined); setMessages([]) }
  }, [notify])

  // Messages never occupy the action lock, retry automatically or reset the socket.
  const sendChat = useCallback(async (text: string) => {
    const socket = transport.current
    if (!socket?.connected || !session.current) return '连接恢复后再试'
    const generation = serial.current
    try {
      const reply = await socket.timeout(6000).emitWithAck('command', { type:'chat', text })
      if (generation === serial.current && reply.ok) return ''
      if (!reply.ok) return reply.error
    } catch { /* Delivery is uncertain. Keep the draft for the sender. */ }
    return '未收到发送确认，请先查看聊天记录'
  }, [])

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
      // Only an explicit invalid-session response can revoke local credentials.
      // Never replay game actions or buy-ins on a failed acknowledgement.
      while (command.type === 'resume' && !reply.ok && !reply.invalidSession) {
        if (generation !== serial.current) return false
        await new Promise(resolve => window.setTimeout(resolve, 750 + Math.random() * 1250))
        if (generation !== serial.current || !socket.connected) return false
        reply = await socket.timeout(10000).emitWithAck('command', command)
      }
      if (generation !== serial.current) return false
      if (!reply.ok) {
        if (command.type === 'resume' && reply.invalidSession) save(null, true)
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
    const socket: Socket<ToClient,ToServer> = io({
      autoConnect: false,
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnectionDelay: 400,
      reconnectionDelayMax: 3000,
      timeout: 10000,
    })
    transport.current = socket
    let backoff = 500
    let reconnectTimer: number | undefined
    let stableTimer: number | undefined
    let hiddenAt = 0
    let lastWake = 0
    let probing = false
    let ready = false
    const clearTimers = () => {
      window.clearTimeout(reconnectTimer)
      window.clearTimeout(stableTimer)
    }
    const reset = () => {
      serial.current++
      inFlight.current = false
      probing = false
      setBusy(false)
    }
    socket.on('connect', () => {
      clearTimers()
      // A full server accepts the transport then immediately disconnects it.
      // Only a sustained connection should reset our backoff.
      stableTimer = window.setTimeout(() => { backoff = 500 }, 5000)
      if (session.current) {
        setStatus('resuming')
        const { room, token } = session.current
        void send({type:'resume', room, token})
      } else setStatus('online')
    })
    socket.on('connect_error', () => setStatus('retry'))
    socket.on('disconnect', reason => {
      clearTimers()
      reset()
      setStatus('retry')
      if (reason === 'io server disconnect') {
        const wait = Math.min(5000, backoff + Math.random() * 400)
        reconnectTimer = window.setTimeout(() => socket.connect(), wait)
        backoff = Math.min(5000, backoff * 2)
      }
    })
    socket.on('state', setView)
    socket.on('chat', message => setMessages(list => [...list, message].slice(-chatLimit)))
    socket.on('chatHistory', setMessages)
    socket.on('invitation', setInvitation)
    socket.on('removed', reason => {
      reset()
      save(null)
      setStatus('online')
      notify(reason)
    })
    let reactionId = 0
    socket.on('reaction', event => setBubble({...event, serial:++reactionId}))
    const close = checkDuplicate(() => session.current, duplicate => {
      if (duplicate) save(null, true)
      ready = true
      socket.connect()
    })
    // Mobile browsers frequently suspend timers or drop TCP when switching apps.
    // On return, reconnect immediately if closed, or probe liveness so half-open
    // sockets recover in seconds instead of waiting for pingTimeout.
    const wake = (forceProbe = false) => {
      if (!ready) return
      const now = Date.now()
      if (now - lastWake < 1200) return
      lastWake = now
      const away = hiddenAt ? now - hiddenAt : 0
      hiddenAt = 0
      if (!socket.connected) {
        clearTimers()
        socket.connect()
        return
      }
      if (probing || (!forceProbe && away < 1500)) return
      probing = true
      const generation = serial.current
      socket.timeout(3500).emitWithAck('sync').catch(() => {
        if (generation === serial.current && socket.connected) {
          socket.disconnect().connect()
        }
      }).finally(() => { probing = false })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now()
      else if (hiddenAt) wake()
    }
    const onPageHide = (e: PageTransitionEvent) => {
      hiddenAt = Date.now()
      if (!e.persisted) { clearTimers(); socket.disconnect() }
    }
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) wake(true) }
    const onOnline = () => wake(true)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('online', onOnline)
    return () => {
      serial.current++
      clearTimers()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('online', onOnline)
      close?.()
      socket.removeAllListeners()
      socket.disconnect()
      window.clearTimeout(noticeTimer.current)
    }
  }, [send, save, notify])

  return {view, invitation, status, busy:busy || status !== 'online', notice, notify, send, bubble, messages, sendChat, restoring: !view && !!session.current}
}
