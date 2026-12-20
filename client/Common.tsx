import { useEffect, useRef, type ReactNode } from 'react'
import { Art, Icon } from './Art'
import type { Sound } from './audio'

export function AudioButton({ sound }: {sound:Sound}) {
  if (!window.AudioContext) return null
  return <button className="tool" type="button" aria-label="音效" aria-pressed={sound.sound} title={sound.sound ? '关闭音效':'开启音效'} onClick={sound.toggle}>
    <Icon id={sound.sound ? 'audioOn' : 'audioOff'}/>
  </button>
}

export function MusicButton({ sound }: {sound:Sound}) {
  if (!window.AudioContext) return null
  return <button type="button" className="tool music" aria-label="背景音乐" aria-pressed={sound.music}
    title={sound.music ? '关闭背景音乐' : '播放背景音乐 · 夜猫慢拍'} onClick={sound.toggleMusic}>
    <Icon id="music"/>
  </button>
}

export function SoundSettings({ sound }: {sound:Sound}) {
  if (!window.AudioContext) return null
  return <div className="sound-settings">
    <div className="music-row">
      <MusicButton sound={sound}/>
      <div className="track-name"><b>夜猫慢拍</b><small>背景音乐</small></div>
      <input type="range" min="0" max="100" aria-label="背景音乐音量" value={sound.volume}
        onChange={e=>sound.setVolume(e.target.valueAsNumber)}/>
      <span className="num">{sound.volume}%</span>
    </div>
    <div className="music-row">
      <AudioButton sound={sound}/><b>牌桌音效</b><small>{sound.sound?'已开启':'已关闭'}</small>
    </div>
  </div>
}

export function Modal({ title, close, children, notice, wide, className }: {
  title:string; close:()=>void; children:ReactNode; notice?:string; wide?:boolean; className?:string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const cls = [wide ? 'wide-dialog' : '', className || ''].filter(Boolean).join(' ')
  return <dialog ref={ref} className={cls} aria-labelledby="modal-title"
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
