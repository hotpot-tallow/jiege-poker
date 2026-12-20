import { useState, type FormEvent } from 'react'
import { defaults } from '../shared/protocol'
import { Art, Icon, RoomLights, Table } from './Art'
import { AudioButton, Modal, MusicButton } from './Common'
import { connectionText, linkedRoom, setRoomURL, type Connection } from './connection'
import type { Sound } from './audio'
import { Marquee } from './Marquee'
import { markTutorialDone, shouldShowTutorial, Tutorial } from './Tutorial'

type Panel = '创建房间' | '加入房间' | '玩法教程' | '新手教程'
function Entry({ create, net }: {create:boolean; net:Connection}) {
  const [blind, setBlind] = useState(String(defaults.smallBlind))
  const [show, setShow] = useState(false)
  const [spectate, setSpectate] = useState(false)
  const [room, setRoom] = useState(()=>linkedRoom().replace(/\D/g,'').slice(0,6))
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (net.busy) return
    const fields = new FormData(event.currentTarget)
    const name = String(fields.get('name')).trim(), password = String(fields.get('password'))
    if (!name) { net.notify('昵称不能为空'); return }
    if (create) {
      const settings = {buyIn:Number(fields.get('buyIn')), smallBlind:Number(blind),
        seconds:Number(fields.get('seconds')), maxPlayers:Number(fields.get('maxPlayers'))}
      void net.send({type:'create', name, password, settings})
    } else void net.send({type:'join', room, name, password, spectate})
  }
  return <form onSubmit={submit} autoComplete="off">
    {!create && <label>房间号
      <input required pattern="[0-9]{6}" inputMode="numeric" maxLength={6} name="room" placeholder="6 位房间号" value={room} onChange={e=>setRoom(e.target.value.replace(/\D/g,''))}/>
    </label>}
    <label>昵称<input required name="name" maxLength={12} autoComplete="off" placeholder="输入你的昵称，最多 12 字"/></label>
    <label>房间口令
      <span className="secret">
        <input type={show?'text':'password'} required name="password" minLength={4} maxLength={32} placeholder={create?'设置 4 至 32 位口令':'请输入房主设置的口令'} autoComplete="new-password"/>
        <button type="button" aria-label={show?'隐藏口令':'显示口令'} onClick={()=>setShow(!show)}><Icon id={show?'muteEye':'eye'}/></button>
      </span>
    </label>
    {create ? <>
      <div className="settings-grid">
        <label>初始筹码<input name="buyIn" type="number" inputMode="numeric" min={Math.max(100,Number(blind)*20)} max={1000000} required defaultValue={defaults.buyIn}/></label>
        <label>小盲 <span className="hint">大盲 {blind ? Number(blind)*2 : '—'}</span>
          <input name="smallBlind" type="number" inputMode="numeric" min="1" max="5000" required value={blind} onChange={e=>setBlind(e.target.value)}/>
        </label>
        <label>人数上限<select name="maxPlayers" defaultValue={defaults.maxPlayers}>
          {Array.from({length:8},(_,i)=><option key={i} value={i+2}>{i+2} 人</option>)}
        </select></label>
        <label>行动时间<select name="seconds" defaultValue={defaults.seconds}>
          {[15,30,60,90].map(v=><option value={v} key={v}>{v} 秒</option>)}
        </select></label>
      </div>
      <p>初始筹码至少为 10 个大盲，仅使用虚拟筹码。</p>
    </> : <label className="check"><input type="checkbox" name="spectate" checked={spectate} onChange={e=>setSpectate(e.target.checked)}/>先旁观，有空位时再入座</label>}
    <button className="primary gold" type="submit" disabled={net.busy}>{net.status !== 'online' ? connectionText[net.status] : net.busy ? '请稍候…' : create ? '确认创建' : spectate ? '旁观牌局' : '确认加入'}</button>
  </form>
}

export function Lobby({net,sound}: {net:Connection;sound:Sound}) {
  const [panel, setPanel] = useState<Panel|null>(() =>
    linkedRoom() ? '加入房间' : shouldShowTutorial() ? '新手教程' : null,
  )
  const isTutorial = panel === '玩法教程' || panel === '新手教程'
  function close() {
    if (net.busy && net.status === 'online') return
    if (panel === '加入房间') setRoomURL()
    if (isTutorial) markTutorialDone()
    setPanel(null)
    net.notify('')
  }
  return <main className="lobby">
    <RoomLights/>
    <div className="inlay" aria-hidden="true">{[0,1,2,3].map(i=><div key={i}/>)}</div>
    <div className="lobby-status"><span className={'led '+net.status}/>{connectionText[net.status]}</div>
    <div className="lobby-tools">
      <button className="help" onClick={()=>setPanel('玩法教程')}><Icon id="rules"/>玩法教程</button>
      <MusicButton sound={sound}/>
      <AudioButton sound={sound}/>
    </div>
    <Table/>
    <div className="entrance">
      <Marquee/>
      <div className="lobby-actions">
        <button className="action gold" onClick={()=>setPanel('创建房间')}><Icon id="create"/><span>创建房间</span></button>
        <button className="action jade" onClick={()=>setPanel('加入房间')}><Icon id="join"/><span>加入房间</span></button>
      </div>
      <div className="disclaimer"><Art id="mark"/>2–9 人联机 <i/> 虚拟筹码 <i/> 仅供娱乐</div>
    </div>
    {panel && <Modal title={panel} close={close} notice={net.notice} className={isTutorial ? 'tutorial-dialog' : undefined}>
      {isTutorial ? <Tutorial onboarding={panel === '新手教程'} close={close}/> : <Entry create={panel==='创建房间'} net={net}/>}
    </Modal>}
  </main>
}
