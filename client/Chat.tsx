import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { chatLength, chatLimit, type RoomView } from '../shared/protocol'
import { Art, Icon } from './Art'
import { Modal } from './Common'
import type { Connection } from './connection'
import './chat.css'

const clock = new Intl.DateTimeFormat('zh-CN', { hour:'2-digit', minute:'2-digit', hour12:false })

type Props = { view:RoomView; net:Connection; active:boolean; toggle:(open:boolean)=>void }

export function Chat({ view, net, active, toggle }: Props) {
  const { messages } = net
  const latest = messages.at(-1)
  const [read, setRead] = useState(0)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [below, setBelow] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const follow = useRef(true)
  const unread = messages.filter(m=>m.from!==view.me && m.id>read).length
  const text = draft.trim().normalize()
  const length = [...text].length
  const online = net.status==='online'
  const canSend = online && !sending && length<=chatLength && /[^\s\p{Cf}]/u.test(text)

  function toEnd() {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
    follow.current = true
    setBelow(false)
  }
  useLayoutEffect(() => {
    if (!active) { follow.current = true; return }
    if (follow.current || latest?.from===view.me) toEnd()
    else setBelow(true)
    setRead(latest?.id ?? 0)
  }, [active, latest, view.me])

  // Mobile keyboards can shrink the visual viewport without resizing the page.
  useEffect(() => {
    const viewport = window.visualViewport
    const dialog = log.current?.closest('dialog')
    if (!active || !viewport || !dialog) return
    const resize = () => {
      dialog.style.setProperty('--chat-height', viewport.height+'px')
      dialog.style.top = viewport.offsetTop+'px'
      dialog.style.bottom = Math.max(0, window.innerHeight-viewport.height-viewport.offsetTop)+'px'
      if (follow.current) toEnd()
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
    }
  }, [active])

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSend) return
    setSending(true)
    setError('')
    input.current?.focus()
    const failure = await net.sendChat(text)
    setSending(false)
    if (failure) setError(failure)
    else setDraft(current=>current===draft?'':current)
  }

  return <>
    <button className="tool chat-toggle" title={unread ? '房间聊天 · '+unread+' 条未读' : '房间聊天'}
      aria-label="房间聊天" aria-haspopup="dialog" aria-expanded={active} onClick={()=>toggle(true)}>
      <Icon id="chat"/><span>聊天</span>
      {!!unread && !active && <b aria-label={unread+' 条未读'}>{unread}</b>}
    </button>
    {active && <Modal className="chat-dialog" title="房间聊天" close={()=>toggle(false)}>
      <div className="chat-info">
        <span><i className={'led '+net.status}/>{online?view.members.filter(m=>m.online).length+' 人在线':'连接恢复中'}</span>
        <span>本房间成员可见，含旁观者</span>
      </div>
      {view.hand?.actor===view.me && <button className="chat-turn" onClick={()=>toggle(false)}>
        <Icon id="timer"/>轮到你了，返回牌桌 ›
      </button>}
      <div className="chat-body">
        <div className="chat-log" role="log" aria-label="聊天记录" aria-live="polite" ref={log}
          onScroll={({currentTarget:el})=>{
            follow.current = el.scrollHeight-el.scrollTop-el.clientHeight<28
            if (follow.current) setBelow(false)
          }}>
          {!messages.length && <div className="chat-empty">
            <Art id="a0"/>
            <strong>和牌友打个招呼吧</strong>
            <span>回到原座位可补看最近 {chatLimit} 条消息</span>
          </div>}
          {messages.map(m=>{
            const mine = m.from===view.me
            return <div key={m.id} className={'chat-item'+(mine?' own':'')}>
              <div className="thumb"><Art id={m.seat===null?'mark':'a'+m.seat}/></div>
              <div className="chat-content">
                <div className="chat-meta">
                  <bdi>{mine?'我':m.name}</bdi>
                  {m.from===view.host && <em>房主</em>}
                  {m.seat===null && <em>旁观</em>}
                  <time dateTime={new Date(m.time).toISOString()}>{clock.format(m.time)}</time>
                </div>
                <div className="chat-text" dir="auto">{m.text}</div>
              </div>
            </div>
          })}
        </div>
        {below && <button className="chat-latest" onClick={toEnd}>↓ 新消息</button>}
      </div>
      {error && <div className="chat-error" role="alert">{error}</div>}
      <form className="chat-compose" onSubmit={submit}>
        <div>
          <input ref={input} aria-label="聊天内容" aria-invalid={length>chatLength} autoComplete="off" maxLength={2*chatLength} enterKeyHint="send"
            placeholder={online?'发消息给大家…':'等待恢复连接…'} value={draft}
            onKeyDown={e=>{if(e.key==='Enter' && e.nativeEvent.isComposing) e.preventDefault()}}
            onChange={e=>{setDraft(e.target.value);setError('')}}/>
          {length>chatLength-15 && <small className={length>chatLength?'over':''}>{length}/{chatLength}</small>}
        </div>
        <button className="gold" aria-label="发送" disabled={!canSend}><Icon id="send"/>{sending?'发送中':'发送'}</button>
      </form>
    </Modal>}
  </>
}
