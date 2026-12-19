import { useEffect, useRef, type ReactNode } from 'react'
import { Art, Icon } from './Art'
import type { Sound } from './connection'

export function AudioButton({ sound }: {sound:Sound}) {
  if (!window.AudioContext) return null
  return <button className="tool" type="button" aria-label="音效" aria-pressed={sound.sound} title={sound.sound ? '关闭音效':'开启音效'} onClick={sound.toggle}>
    <Icon id={sound.sound ? 'audioOn' : 'audioOff'}/>
  </button>
}

export function Modal({ title, close, children, notice, wide }: {
  title:string; close:()=>void; children:ReactNode; notice?:string; wide?:boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={ref} className={wide?'wide-dialog':''} aria-labelledby="modal-title"
    onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{
      if (e.target !== ref.current) return
      const {left, right, top, bottom} = ref.current.getBoundingClientRect()
      if (e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom) close()
    }}>
    <div className="modal-top">
      <h2 id="modal-title"><Art id="mark"/>{title}</h2>
      <button type="button" className="close" onClick={close} aria-label="关闭"><Icon id="x"/></button>
    </div>
    {children}
    {notice && <div className="feedback" role="alert">{notice}</div>}
  </dialog>
}

export function Rules() {
  return <div className="rules">
    <h3>无限注德州 · 2 至 9 人</h3>
    <p>由房主开局。每人两张底牌，桌面依次发出三张翻牌、一张转牌和一张河牌。用底牌和公共牌中的任意五张，组成最强的牌。</p>
    <h3>如何行动</h3>
    <p>D 代表庄家。翻牌前从大盲左侧开始，之后从庄家左侧开始，顺时针行动。有下注时可跟注、加注或弃牌，无需跟注时可过牌。加注金额含本轮已投入的筹码。</p>
    <p>倒计时结束时，可以过牌就自动过牌，否则自动弃牌。掉线会保留座位，主动离桌则立即弃牌，已全下的玩家仍可参与结算。</p>
    <p>第一手开始前入座会自动获得初始筹码。此后新入座、重新入座或用完筹码的玩家，需要房主在两手之间通过「成员管理」发码或补码。</p>
    <p>全下后无需继续操作，只参与有资格争夺的底池。其他人都弃牌时直接获胜，否则在最后一轮后摊牌，同牌力平分相应底池。</p>
    <h3>牌型从大到小</h3>
    <p>同花顺（含皇家同花顺） ＞ 四条 ＞ 葫芦 ＞ 同花 ＞ 顺子 ＞ 三条 ＞ 两对 ＞ 一对 ＞ 高牌。花色不分大小。</p>
    <div className="line">仅供好友娱乐，虚拟筹码无现金价值。</div>
  </div>
}
