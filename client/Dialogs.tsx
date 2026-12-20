import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import type { RoomView } from '../shared/protocol'
import { Art, Icon, money, Paper, signed } from './Art'
import { Modal, SoundSettings } from './Common'
import type { Connection } from './connection'
import type { Sound } from './audio'
import { markTutorialDone, Tutorial } from './Tutorial'

export const names = {
  invite:'邀请好友', menu:'牌桌菜单', rules:'玩法教程', history:'牌局记录', stats:'战绩',
  members:'成员管理', leave:'离开房间', result:'本手结算',
}
export type Panel = keyof typeof names

function Invite({view,net}:{view:RoomView;net:Connection}) {
  const info = net.invitation
  if (info?.status === 'checking') return <p role="status">正在验证外网链接，首次连接可能需要两分钟。你可以先关闭窗口，验证后这里会显示邀请二维码。</p>
  if (info?.status === 'unavailable') return <p className="local">外网通道未连接，本机牌局仍可继续。请房主查看启动窗口中的提示。</p>
  const base = info && 'url' in info ? info.url : view.inviteBase || location.origin
  const direct = info && 'url' in info ? info.directUrl : undefined
  return <InviteCode key={base + (direct || '')} view={view} base={base} direct={direct} pending={info?.status==='unverified'} fixed={info && 'url' in info ? info.fixed : undefined}/>
}

function InviteCode({view,base,direct,pending,fixed}:{view:RoomView;base:string;direct?:string;pending:boolean;fixed?:boolean}) {
  const field = useRef<HTMLInputElement>(null)
  const [lobby,setLobby] = useState(false)
  const link = new URL(new URL(!lobby && direct ? direct : base).origin)
  if (!lobby) link.searchParams.set('room',view.room)
  const url = link.href
  const local = /^(127\.|localhost$|\[::1\]$|0\.0\.0\.0$)/i.test(link.hostname)
  const [code,setCode] = useState('')
  const [label,setLabel] = useState('')
  useEffect(()=>{
    let cancelled = false
    setLabel('')
    setCode('')
    QRCode.toDataURL(url, {margin:3,width:440,color:{dark:'#071b1a'}})
      .then(src=>{ if (!cancelled) setCode(src) })
      .catch(()=>{ if (!cancelled) setCode('error') })
    return ()=>{ cancelled = true }
  },[url])
  async function copy(){
    try { await navigator.clipboard.writeText(url); setLabel('链接已复制') }
    catch {
      field.current?.select()
      setLabel(document.execCommand('copy')?'链接已复制':'请手动复制已选中的链接')
    }
  }
  return <div className="invitation">
    {fixed && <div className="invite-choice">
      <button aria-pressed={!lobby} onClick={()=>setLobby(false)}>{direct ? '国内直连进房' : '邀请进房'}</button>
      <button aria-pressed={lobby} onClick={()=>setLobby(true)}>固定大厅</button>
    </div>}
    <div className="qr">{code && code!=='error' ? <img src={code} alt="邀请二维码"/> : code==='error'?'请使用链接':'生成中…'}</div>
    {!lobby && <p>房间号 <b className="num">{view.room}</b></p>}
    {pending && <p className="local">本机暂未验证此网址，建议先用手机移动网络试连。</p>}
    {fixed===false && <p className="local">临时链接，仅本次启动有效。</p>}
    {lobby ? <p>保存这个二维码，下次开桌也能用。进入大厅后输入房间号和口令。</p> :
      local ? <p className="local">此链接和二维码仅本机可用。可在本机新标签页加入。</p> :
      direct ? <p>国内低延迟直连链接，好友扫码或点开直接进房，请单独告知口令。</p> :
      <p>好友扫码或打开链接后加入，请单独告知口令。</p>}
    <input className="url" ref={field} aria-label="邀请链接" readOnly value={url} onFocus={e=>e.target.select()}/>
    <button id="copy" className="primary gold" onClick={copy}><Icon id="copy"/>{label||(lobby?'复制固定大厅链接':'复制邀请链接')}</button>
  </div>
}

function Members({view,net}:{view:RoomView;net:Connection}) {
  const [confirm,setConfirm] = useState<{type:'remove'|'rebuy'; playerId:string}>()
  const isHost = view.host===view.me
  const locked = !!view.hand && view.hand.street!=='finished'
  const seated = view.members.filter(m=>m.seat!==null).length
  const target = view.members.find(m=>m.id===confirm?.playerId)
  const funding = target?.totalBuyIn ? '补码' : '发码'
  if (confirm && target && isHost && !locked) return <>
    <p>{confirm.type==='rebuy' ? <>为 <strong>{target.name}</strong> {target.totalBuyIn?'补充':'发放'} {money(view.settings.buyIn)} 枚虚拟筹码？</> : <>确定从房间移出 <strong>{target.name}</strong>？</>}</p>
    <div className="confirm">
      <button className="secondary" onClick={()=>setConfirm(undefined)}>取消</button>
      <button className={confirm.type==='rebuy'?'primary gold':'danger'} disabled={net.busy}
        onClick={async()=>{if(await net.send(confirm)) setConfirm(undefined)}}>{confirm.type==='rebuy'?'确认'+funding:'确认移出'}</button>
    </div>
  </>
  return <>
    <p>入座 {seated} / {view.settings.maxPlayers} 人　旁观 {view.members.length-seated} 人
      {view.members.some(m=>m.id===view.host && !m.online) && <><br/>房主暂时离线，回来后可继续管理牌桌。</>}
      {isHost && locked && <><br/>本手结束后可发码、补码或移出成员。</>}
      {isHost && !locked && view.members.some(m=>m.seat!==null&&!m.totalBuyIn) && <><br/>新入座玩家需要你发码后才能参赛。</>}</p>
    {view.members.map(m=><div className="line member" key={m.id}>
      <div className="thumb"><Art id={m.seat===null?'mark':'a'+m.seat}/></div>
      <div className="member-name">
        <strong>{m.name}{m.id===view.me?'（你）':''}</strong>
        <small>{!m.online?'离线 · ':''}{m.id===view.host?'房主 · ':''}{m.seat===null?'旁观':!m.totalBuyIn?'等待发码':money(m.stack)+' 筹码'}</small>
      </div>
      {isHost && !locked && <>
        {m.seat!==null && <button className="add" disabled={net.busy} onClick={()=>setConfirm({type:'rebuy', playerId:m.id})}>{m.totalBuyIn?'补码':'发码'}</button>}
        {m.id!==view.me && <button className="remove" disabled={net.busy} onClick={()=>setConfirm({type:'remove', playerId:m.id})}>移出</button>}
      </>}
    </div>)}
  </>
}

function Results({view}:{view:RoomView}) {
  const hand = view.hand
  if (!hand || hand.street!=='finished') return <p>已开始下一手。上一手结算可在牌局记录中查看。</p>
  const revealed = hand.players.filter(p=>!p.folded && p.cards.length)
  return <>
    <p>第 {view.handNo} 手 · 总底池 {money(hand.pot)}</p>
    {hand.awards.map((award,i)=><div key={i} className="award">
      <div className="line"><strong>{hand.players.find(p=>p.id===award.id)?.name}</strong><b className="num">+{money(award.amount)}</b></div>
      <p>{award.reason}</p>
      {!!award.best.length && <div className="best-five">{award.best.map(c=><Paper key={c} card={c}/>)}</div>}
    </div>)}
    {revealed.length>1 && <>
      <h3>摊牌手牌</h3>
      {revealed.map(player=><div key={player.id} className="line reveal">
        <strong>{player.name}{player.id===view.me?'（你）':''}</strong>
        <div>{player.cards.map(card=><Paper key={card} card={card}/>)}</div>
      </div>)}
    </>}
  </>
}

function History({view}:{view:RoomView}) {
  const hand = view.hand
  const logs = hand && !view.history.some(entry=>entry.handNo===view.handNo) ?
    [{handNo:view.handNo, summary:'进行中', log:hand.log}, ...view.history] : view.history
  if (!logs.length) return <p>发牌后，行动记录会出现在这里。</p>
  return <>{logs.map(({handNo,summary,log},i)=><details key={handNo} open={i===0}>
    <summary>第 {handNo} 手　{summary}</summary>
    <ol>{log.map((message,index)=><li key={index}>{message}</li>)}</ol>
  </details>)}</>
}

function Stats({view}:{view:RoomView}) {
  const current = view.hand?.street==='finished' ? null : view.hand
  const members = view.members.filter(m=>m.seat!==null)
  const rows = [...members,...view.departed]
  return <>
    <p>本房间虚拟筹码 · 每次入座单独记录{current && <><br/>净变化暂不计入进行中的这一手。</>}</p>
    <table><thead><tr><th>昵称</th><th>累计带入</th><th>剩余</th><th>净变化</th></tr></thead>
      <tbody>{rows.map((m,i)=>{
        const left = i>=members.length
        const committed = left ? 0 : current?.players.find(p=>p.id===m.id)?.committed || 0
        const diff = m.stack + committed - m.totalBuyIn
        return <tr key={m.id}><td>{m.name}{left&&m.id?<small>（已离桌）</small>:m.id===view.me?'（你）':''}</td><td>{money(m.totalBuyIn)}</td>
          <td>{money(m.stack)}</td><td className={diff>0?'up':diff<0?'down':''}>{signed(diff)}</td></tr>
      })}</tbody>
    </table>
  </>
}

export function Dialogs({view,net,panel,onboarding,open,sound}:{
  view:RoomView;net:Connection;panel:Panel;onboarding?:boolean;open:(name:Panel|null)=>void;sound:Sound
}) {
  const {settings:s} = view
  const leaving = view.hand?.street==='finished' ? undefined : view.hand?.players.find(p=>p.id===view.me)
  const close = () => {
    if (panel === 'rules') markTutorialDone()
    open(null)
    net.notify('')
  }
  const links = [['members','group'],['history','book'],['stats','trophy'],['rules','rules']] as const
  const title = panel === 'rules' && onboarding ? '新手教程' : names[panel]
  return <Modal key={panel} title={title} close={close} notice={net.notice} wide={panel==='stats'||panel==='members'} className={panel==='rules'?'tutorial-dialog':undefined}>
    {panel==='invite' && <Invite view={view} net={net}/>}
    {panel==='rules' && <Tutorial onboarding={onboarding} close={close} initialStep={onboarding || !view.hand ? 0 : 2}/>}
    {panel==='members' && <Members view={view} net={net}/>}
    {panel==='stats' && <Stats view={view}/>}
    {panel==='result' && <Results view={view}/>}
    {panel==='history' && <History view={view}/>}
    {panel==='leave' && <>
      <p>确定离开房间 {view.room}？离开后无法恢复当前座位和筹码。</p>
      {view.host===view.me && view.members.length>1 && <p>主动离开会移交房主。临时切换应用可保留房主身份。</p>}
      {leaving && !leaving.folded && <p>{leaving.allIn?'你已全下，本手仍会摊牌结算，结果计入离桌战绩。':'离开将立即弃牌，即使还没轮到你行动。'}</p>}
      {view.handNo>0 && <p>重新入座需房主发码。</p>}
      <div className="confirm"><button className="secondary" onClick={close}>取消</button><button className="danger" disabled={net.busy} onClick={()=>net.send({type:'leave'})}>确认离开</button></div>
    </>}
    {panel==='menu' && <>
      <div className="line"><b>房间号　{view.room}</b>{view.host===view.me && <span>你是房主</span>}</div>
      <p>初始筹码 {money(s.buyIn)}　盲注 {s.smallBlind} / {s.smallBlind*2}<br/>行动时间 {s.seconds} 秒　最多 {s.maxPlayers} 人</p>
      <SoundSettings sound={sound}/>
      <div className="menu-grid">{links.map(([name,icon])=><button className="secondary" key={name} onClick={()=>open(name)}><Icon id={icon}/>{names[name]}</button>)}</div>
      <button className="danger" onClick={()=>open('leave')}><Icon id="exit"/>离开房间</button>
    </>}
  </Modal>
}
