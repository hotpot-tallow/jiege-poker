import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { RoomView } from '../shared/protocol'
import type { HandView, Street } from '../shared/game'
import { Art, Chips, Icon, money, Paper, PlayingCard, RoomLights, Table } from './Art'
import type { Connection } from './connection'
import type { Panel } from './Dialogs'

type Mode = 'wide' | 'mid' | 'tall'
type Point = [number,number]
type Props = {view:RoomView;open:(panel:Panel)=>void;bubble:Connection['bubble']}
const streets:Record<Street,string> = {preflop:'翻牌前',flop:'翻牌圈',turn:'转牌圈',river:'河牌圈',finished:'本手结束'}

// Coordinates are the horizontal centre and top of each opponent, clockwise
// from the bottom seat. Portrait screens leave the full width for the board.
function layout(n:number,mode:Mode): Point[] {
  const tall = mode==='tall'
  const centre:Point = [50,2]
  const low:Point = tall?[13,58.5]:mode==='wide'?[8.8,58]:[10.5,58]
  const high:Point = tall?[13,18.8]:[13,13]
  const edge:Point = tall?[13,4]:[14,6]
  const mid:Point = mode==='wide'?[6.8,34]:[9.4,34]
  const outer:Point = tall?[13,1.5]:[11,4]
  const mirror = ([x,y]:Point):Point=>[100-x,y]
  const pair = (...points:Point[]):Point[]=>[...points,...points.map(mirror).reverse()]
  const odd = (...points:Point[]):Point[]=>[...points,centre,...points.map(mirror).reverse()]
  switch (n) {
    case 0:return []
    case 1:return [centre]
    case 2:return pair(tall?high:[17,13])
    case 3:return odd(tall?high:[10.5,35])
    case 4:return pair(low,edge)
    case 5:return odd(low,high)
    case 6:return pair(low,high,[tall?32:35,2])
    case 7:return odd(low,tall?[13,20]:[9,31],tall?outer:[21,3])
    case 8:return tall ?
      [[50,58.5],low,[13,20],outer,centre,mirror(outer),[87,20],mirror(low)] :
      pair(low,mid,outer,[mode==='mid'?34:36,2])
    default:return []
  }
}

function Countdown({view}:{view:RoomView}) {
  const [seconds,setSeconds] = useState(0)
  useLayoutEffect(()=>{
    const now = performance.now()
    const tick = () => setSeconds(Math.max(0,Math.ceil(((view.deadline||0)-view.serverTime-(performance.now()-now))/1000)))
    tick()
    const timer = window.setInterval(tick,200)
    return ()=>window.clearInterval(timer)
  }, [view])
  return <span className={'countdown'+(seconds<=5?' urgent':'')}><Icon id="timer"/>{seconds}s</span>
}

function Seat({view,seat,point,front,bubble}: Omit<Props,'open'> & {seat:number;point:Point;front:boolean}) {
  const {hand,me} = view
  const member = view.members.find(m=>m.seat===seat)
  const player = hand?.players.find(p=>p.seat===seat && (member ? p.id===member.id : hand.street!=='finished'))
  const user = member || player
  const id = user?.id
  const mine = me===id
  const done = hand?.street==='finished'
  const winner = !!id && hand?.awards.some(a=>a.id===id)
  const acting = !!id && hand?.actor===id
  const reveal = !!player?.cards.length
  const [x,y] = point
  const pos = {left:x+'%',top:y+'%'} as CSSProperties
  const cls = ['seat',front?'front':'',mine?'mine':'',x>50?'right-seat':'',
    y===34||y===31||y===35?'side':'',winner?'win':'',acting?'acting':'',
    player?.folded?'folded':'',!member?.online?'offline':''].join(' ')
  const stack = user?.stack ?? 0
  const caption = !member ? '已离开' : !member.online ? '离线' : !hand ? member.id===view.host?'房主':'已就绪' :
    !player ? member.totalBuyIn?'等待开局':'等待发码' : winner ? '胜出' : player.folded ? '已弃牌' : done ?
      reveal ? '亮牌':'本手结束' : player.allIn?'全下':player.action.replace(/\s+\d+$/, '') || '待行动'
  if (!user) return <div className={'seat vacant'+(front?' front':'')} style={pos}><div><Icon id="group"/></div>空位</div>
  return <div className={cls} style={pos} data-seat={seat} title={user.name}>
    {player && !mine && !player.folded && (reveal||!done) &&
      <div key={view.handNo} className={'pocket deal'+(reveal?' showdown':'')}>
        <Paper card={player.cards[0]}/><Paper card={player.cards[1]}/>
      </div>}
    <div className="portrait">
      <div className="face"><Art id={'a'+seat}/></div>
      {hand?.dealer===id && <span className="dealer" title="庄家">D</span>}
      {view.host===id && !hand && <span className="crown" title="房主"><Icon id="crown"/></span>}
      {acting && view.deadline && <Countdown view={view}/>}
    </div>
    <div className={'plaque'+(stack>=1000000?' rich':'')}>
      <div className="name">
        {hand && view.host===id && <span title="房主" aria-label="房主"><Icon id="crown"/></span>}
        {user.name}{mine?'（你）':''}
      </div>
      <div className="bank num"><Art id="coin"/>{money(stack)}</div>
    </div>
    <div className={'state'+(acting||winner?' warm':'')+((player?.bet||0)>99999?' big-stake':'')}>
      {acting ? '行动中' : caption}
      {!done && !!player?.bet && <span className="stake" key={player.bet}>{money(player.bet)}</span>}
    </div>
    {bubble && bubble.id===id && <div key={bubble.serial} className="bubble">{bubble.emoji}</div>}
  </div>
}

function BoardCards({hand,view,open}: Pick<Props,'view'|'open'> & {hand:HandView}) {
  const me = hand.players.find(p=>p.id===view.me)
  const done = hand.street==='finished'
  const winner = hand.awards[0]
  const winnerName = hand.players.find(p=>p.id===winner?.id)?.name
  const acting = hand.actor===view.me
  const best = hand.awards.flatMap(a=>a.best)
  const uniqueWinners = new Set(hand.awards.map(a=>a.id))
  return <>
    <div className={'pot'+(hand.pot>=100000?' large-pot':'')}>
      <div className="pot-art" key={hand.pot}><Chips/></div>
      <span className="pot-label">{done?'总底池':'底池'}</span>
      <b key={hand.pot} className="num pop" id="total">{money(hand.pot)}</b>
    </div>
    <div className="board" aria-label="公共牌">{Array.from({length:5},(_,i)=>
      <PlayingCard key={hand.board[i]||i} card={hand.board[i]} best={best.includes(hand.board[i])}/>)}</div>
    <div className="round"><i/>{streets[hand.street]}<i/></div>
    {!!me?.cards.length && <div className={'hole'+(me.folded?' dead':'')} aria-label="你的手牌">
      {me.cards.map(c=><PlayingCard card={c} best={best.includes(c)} key={c}/>)}
    </div>}
    {done && winner ? <div className="turn">
      <button className="summary" onClick={()=>open('result')} aria-label="查看本手结算">
        <Icon id="trophy"/><strong>{uniqueWinners.size===1?winnerName:uniqueWinners.size+' 人'}胜出</strong>
        {hand.awards.length===1 && <b className="num">+{money(winner.amount)}</b>}
        <span>查看结算 ›</span>
      </button>
    </div> : me && <div className={'turn'+(acting?'':' passive')}>
      <div className="tag">{acting&&<Icon id="chev"/>}{acting?'轮到你':me.folded?'已弃牌':me.allIn?'已全下':'等待行动'}</div>
      <div className={'price'+((acting?hand.legal?.call||0:me.committed)>99999?' big-price':'')}>
        {acting && hand.legal?.call ? <>跟注需 <b className="num">{money(hand.legal.call)}</b></> :
          acting ? '可以过牌' : <>投入 <b className="num">{money(me.committed)}</b></>}
      </div>
    </div>}
  </>
}

function Waiting({view,open}:Pick<Props,'view'|'open'>) {
  const {settings:s} = view
  return <div className="waiting">
    <div className="waiting-title"><i/>好友局 · 无限注德州<i/></div>
    <button onClick={()=>open('invite')} aria-label="查看邀请链接">
      <span>房间号</span><b className="num">{view.room}</b><Icon id="plus"/>
    </button>
    <div>初始筹码 {money(s.buyIn)}　·　每人 {s.seconds} 秒</div>
  </div>
}

export function Board({view,bubble,open}:Props) {
  const ref = useRef<HTMLElement>(null)
  const [mode,setMode] = useState<Mode>('wide')
  useLayoutEffect(()=>{
    const stage = ref.current!
    function fit(){
      const w=stage.clientWidth, h=stage.clientHeight
      const m = w/h<.99?'tall':w/h<1.55?'mid':'wide'
      const scale = m==='wide'?Math.min(w/1220,h/690):m==='mid'?Math.min(w/706,h/680):Math.min(w/413,h/647)
      document.documentElement.style.fontSize=scale+'px'
      setMode(m)
    }
    const observer = new ResizeObserver(fit)
    observer.observe(stage)
    fit()
    return ()=>{observer.disconnect();document.documentElement.style.removeProperty('font-size')}
  },[])
  const member = view.members.find(m=>m.id===view.me)
  const start = member?.seat ?? 0
  const occupied = new Set(view.members.map(m=>m.seat))
  if (view.hand && view.hand.street!=='finished') view.hand.players.forEach(p=>occupied.add(p.seat))
  const max = view.settings.maxPlayers
  const seats = Array.from({length:max},(_,i)=>(i+start)%max).filter(i=>!view.hand||occupied.has(i))
  const points = layout(seats.length-1,mode)
  const observer = member?.seat===null
  const spectatorReact = bubble && view.members.find(m=>m.id===bubble.id && m.seat===null)
  const className = 'stage '+mode+(seats.length>=7?' dense':'')+(view.hand?'':' idle')+(observer?' observing':'')
  return <main ref={ref} className={className} aria-label="好友局牌桌">
    <RoomLights/>
    <section className="arena" aria-label="牌桌">
      <Table/>
      {seats.map((seat,i)=><Seat key={seat} seat={seat} front={i===0} point={i===0?[50,76]:points[i-1]} view={view} bubble={bubble}/>)}
      {view.hand ? <BoardCards hand={view.hand} key={view.handNo} view={view} open={open}/> : <Waiting view={view} open={open}/>}
      {spectatorReact && <div key={bubble.serial} className="bubble spectator">{spectatorReact.name} {bubble.emoji}</div>}
    </section>
  </main>
}
