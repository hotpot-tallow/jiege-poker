import { useState, type CSSProperties } from 'react'
import type { RoomView } from '../shared/protocol'
import type { Action, HandView } from '../shared/game'
import { Icon, money } from './Art'
import type { Connection } from './connection'
import type { Sound } from './audio'
import type { Panel } from './Dialogs'

type Props = {view:RoomView;net:Connection;sound:Sound;open:(panel:Panel)=>void}

function Betting({view,net,sound,hand}:Props & {hand:HandView}) {
  const legal = hand.actor===view.me ? hand.legal : null
  const player = hand.players.find(p=>p.id===view.me)
  const {min, max, call, canRaise} = legal ?? { min:0,max:0,call:0,canRaise:false }
  const [amount, setAmount] = useState(String(min))
  const [picked, setPicked] = useState('')
  const target = Math.min(max, Math.max(min, Math.round(Number(amount))))
  const enabled = !!legal && !net.busy
  const adjustable = enabled && canRaise && max>min
  const step = view.settings.smallBlind
  const fullCall = call>0 && call===player?.stack
  const verb = hand.players.some(p=>p.bet>0) ? '加注到' : '下注'
  const presets = [['⅓ 池',1/3],['½ 池',.5],['满池',1],['全下',Infinity]] as const
  function select(value:number, key='') {
    setAmount(String(Math.max(min,Math.min(Math.round(value),max))))
    setPicked(key)
  }
  function act(action:Action) {
    if (enabled) void net.send({type:'act',turnId:view.turnId,action})
  }
  const large = max>=10000 || call>=10000 || fullCall
  return <div className={'console'+(!enabled?' locked':'')+(large?' large':'')}>
    <div className={'wager'+(!canRaise?' readonly':'')}>
      <div className="sizing">
        <div className="amount">
          <button disabled={!adjustable||target===min} aria-label={'减少 '+step} onClick={()=>select(target-step)}>−</button>
          <input type="text" inputMode="numeric" aria-label="下注总额" id="amount" className="num" autoComplete="off"
            disabled={!adjustable} value={canRaise?amount:'—'} onFocus={e=>e.target.select()}
            onChange={e=>{setPicked('');setAmount(e.target.value.replace(/\D/g,'').slice(0,16))}}
            onBlur={()=>select(target,picked)}/>
          <button disabled={!adjustable||target===max} aria-label={'增加 '+step} onClick={()=>select(target+step)}>+</button>
        </div>
        <div className="presets">{presets.map(([name,ratio])=>
          <button key={name} className={picked===name?'picked':''} disabled={!canRaise||!enabled} title={name==='全下'?'将下注总额设为全部筹码':'按跟注后的底池计算加注额'}
            onClick={()=>{
              sound.play?.(580)
              select(ratio===Infinity ? max : (player?.bet||0)+call+(hand.pot+call)*ratio,name)
            }}>{name}</button>)}</div>
      </div>
      <div className="range-line"><label htmlFor="range">{verb}</label>
        <div className="track" style={{'--f':max===min ? (canRaise?1:0):(target-min)/(max-min)} as CSSProperties}>
          <input id="range" type="range" min={min} max={max} value={target} disabled={!adjustable} onChange={e=>select(e.target.valueAsNumber)}/>
        </div>
      </div>
    </div>
    <div className="actions">
      <button id="fold" className="action" disabled={!enabled} onClick={()=>act({type:'fold'})}><Icon id="discard"/>弃牌</button>
      <button id="call" className="action" disabled={!enabled} onClick={()=>act({type:call?'call':'check'})}>
        {!legal?'跟注':call?fullCall?'跟注全下':'跟注':'过牌'}{call>0 && <b className="num">{money(call)}</b>}
      </button>
      <button id="raise" className="action" disabled={!enabled||!canRaise} onClick={()=>act({type:'raise',to:target})}>
        {canRaise ? target===max?'全下':verb : '加注'}{canRaise && <b className="num">{money(target)}</b>}
      </button>
    </div>
  </div>
}

export function Controls(props:Props) {
  const {view,net,open} = props
  const {hand,settings,members,me,host} = view
  const seated = members.filter(m=>m.seat!==null)
  const ready = seated.filter(m=>m.online && m.stack>0).length
  const spectator = !seated.some(m=>m.id===me)
  const occupied = new Set(seated.map(m=>m.seat))
  const active = hand && hand.street!=='finished'
  const player = hand?.players.find(p=>p.id===me)
  if (active) hand.players.forEach(p=>occupied.add(p.seat))
  const full = occupied.size>=settings.maxPlayers
  if (active && player && !player.folded && !player.allIn) {
    return <footer><Betting key={view.turnId} {...props} hand={hand}/></footer>
  }
  const empty = seated.some(m=>m.online && m.stack===0 && (m.id===me || host===me))
  const pending = seated.some(m=>m.online && !m.totalBuyIn && (m.id===me || (host===me&&!active)))
  const awaitingHost = !active && members.some(m=>m.id===host && !m.online)
  const status = awaitingHost ? '等待房主回来' : spectator ? '正在旁观' : pending ? host===me?'请在管理中发码':'等待房主发码'
    : active ? player?.folded?'已弃牌':player?.allIn?'已全下':'下一手入局'
    : empty ? host===me?'可在管理中补码':'等待房主补码'
    : ready<2?'等待玩家入座':host===me?'可以开始了':'等待房主开局'
  return <footer className="between">
    <div className="auxiliary">
      <div className="foot-text">
        <strong>{status}</strong><small>{active ? '第 '+view.handNo+' 手进行中' : '就绪 '+ready+' / '+settings.maxPlayers+' 人'}</small>
      </div>
      {!active && <button className="secondary" onClick={()=>open('members')}><Icon id="group"/>成员管理</button>}
      {active && !spectator && <button className="secondary" onClick={()=>open('history')}><Icon id="book"/>查看本手</button>}
      {spectator && <button className="primary gold" disabled={net.busy||full} onClick={()=>net.send({type:'sit'})}>{full?'座位已满':'入座'}</button>}
      {host===me && !active && <button className="primary gold start" disabled={net.busy||ready<2} onClick={()=>net.send({type:'start'})}>{hand?'下一手':'开始游戏'}</button>}
      {host!==me && !active && !spectator && <button className="primary gold" onClick={()=>open(hand?'result':'invite')}>{hand?'本手结算':'分享房间'}</button>}
    </div>
  </footer>
}
