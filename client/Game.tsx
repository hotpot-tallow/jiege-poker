import { useEffect, useRef, useState } from 'react'
import { reactions, type RoomView } from '../shared/protocol'
import { Art, Icon } from './Art'
import { AudioButton } from './Common'
import { Board } from './Board'
import { Controls } from './Controls'
import { Dialogs, type Panel } from './Dialogs'
import { connectionText, type Connection, type Sound } from './connection'

function Reactions({net}:{net:Connection}) {
  const [active,setActive] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if (!active) return
    const close = (e:PointerEvent)=>{if(!box.current?.contains(e.target as Node)) setActive(false)}
    const escape = (e:KeyboardEvent)=>{if(e.key==='Escape') setActive(false)}
    document.addEventListener('pointerdown',close)
    document.addEventListener('keydown',escape)
    return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape)}
  },[active])
  return <div ref={box}>
    <button className="tool" title="发送表情" aria-label="发送表情" aria-expanded={active} onClick={()=>setActive(!active)}><Icon id="smile"/></button>
    {active && <div className="emojis">{reactions.map(emoji=>
      <button key={emoji} disabled={net.busy} onClick={()=>{setActive(false);void net.send({type:'react',emoji})}}>{emoji}</button>)}</div>}
  </div>
}

export function Game({view,net,sound}:{view:RoomView;net:Connection;sound:Sound}) {
  const [panel,open] = useState<Panel|null>(null)
  const {hand,me,settings} = view
  const lastView = useRef<RoomView>(view)
  useEffect(()=>{
    const previous = lastView.current
    lastView.current = view
    if (!hand || previous===view) return
    if (hand.actor===me && previous.turnId!==view.turnId) {
      open(null)
      sound.play?.(650);sound.play?.(880,.09)
    } else if (hand.street==='finished' && previous.hand?.street!=='finished') {
      sound.play?.(600);sound.play?.(800,.08);sound.play?.(980,.16,.28)
    } else if (previous.hand?.pot!==hand.pot) sound.play?.(420,0,.12)
  },[view,hand,sound,me])
  return <div id="app">
    <header>
      <div className="brand"><Art id="mark"/><b>杰哥扑克</b></div>
      <div className="metadata">
        <div className="room game">房间号 <b className="num">{view.room}</b></div>
        <span>{hand?<>第 <b className="num">{view.handNo}</b> 手</>:'等待开局'}</span>
        <span className="blinds">盲注 <b className="num">{settings.smallBlind} / {settings.smallBlind*2}</b></span>
      </div>
      <div className="tools">
        <AudioButton sound={sound}/>
        <button className="tool stats" title="战绩" aria-label="战绩" onClick={()=>open('stats')}><Icon id="trophy"/></button>
        <button className="tool history" title="牌局记录" aria-label="牌局记录" onClick={()=>open('history')}><Icon id="book"/></button>
        <Reactions net={net}/>
        <button className="invite" id="invite" aria-label="邀请好友" onClick={()=>open('invite')}><Icon id="plus"/><span>邀请<span className="more">好友</span></span></button>
        <button className="tool" aria-label="牌桌菜单" title="牌桌菜单" onClick={()=>open('menu')}><Icon id="menu"/></button>
      </div>
    </header>
    <Board view={view} bubble={net.bubble} open={open}/>
    <Controls view={view} net={net} sound={sound} open={open}/>
    {panel&&<Dialogs open={open} panel={panel} net={net} view={view} sound={sound}/>}
    {net.status!=='online' && <div className="toast" role="status">{connectionText[net.status]}…</div>}
  </div>
}
