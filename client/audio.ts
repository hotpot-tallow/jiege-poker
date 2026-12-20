import { useCallback, useEffect, useRef, useState } from 'react'
import { startMusic } from './music'

const key = 'jiege.audio.v1'
function preferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      music: saved.music===true, sound: saved.sound===true,
      volume: Number.isInteger(saved.volume) && saved.volume>=0 && saved.volume<=100 ? Number(saved.volume) : 35,
    }
  } catch { return { music:false, sound:false, volume:35 } }
}

export function useSound() {
  const [settings, setSettings] = useState(preferences)
  const { music, sound, volume } = settings
  const [context, setContext] = useState<AudioContext>()
  const track = useRef<ReturnType<typeof startMusic> | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const active = sound || music

  const unlock = useCallback(() => {
    if (!window.AudioContext || document.hidden) return
    if (!audio.current) {
      audio.current = new AudioContext()
      setContext(audio.current)
    }
    if (audio.current.state!=='running') void audio.current.resume().catch(()=>{})
  }, [])

  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(settings)) } catch { /* Private browsing. */ }
  }, [settings])

  useEffect(() => {
    const pause = () => { void audio.current?.suspend().catch(()=>{}) }
    if (!active) { pause(); return }
    // Restore an opted-in player on a gesture, including on mobile browsers
    // that require fresh interaction after a lock or audio interruption.
    const visibility = () => {
      if (document.hidden) pause()
      else if (audio.current) unlock()
    }
    window.addEventListener('click', unlock, true)
    window.addEventListener('keydown', unlock, true)
    window.addEventListener('pagehide', pause)
    window.addEventListener('pageshow', visibility)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('click', unlock, true)
      window.removeEventListener('keydown', unlock, true)
      window.removeEventListener('pagehide', pause)
      window.removeEventListener('pageshow', visibility)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active, unlock])

  useEffect(() => {
    if (!music || !context) return
    const player = startMusic(context)
    track.current = player
    return () => { player.stop(); track.current = null }
  }, [music, context])
  useEffect(() => { track.current?.volume(volume) }, [music, context, volume])
  useEffect(() => () => { void audio.current?.close(); audio.current = null }, [])

  const play = useCallback((frequency:number, delay=0, length=.16) => {
    const ctx = audio.current
    if (ctx?.state !== 'running' || document.hidden) return
    const start = ctx.currentTime + delay, osc = ctx.createOscillator(), gain = ctx.createGain()
    osc.frequency.value = frequency
    gain.gain.setValueAtTime(.0001, start)
    gain.gain.exponentialRampToValueAtTime(.06, start + .008)
    gain.gain.exponentialRampToValueAtTime(.0001, start + length)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(start+length)
  }, [])
  return {
    ...settings,
    toggle() {
      if (!sound) { unlock(); play(780,.03) }
      setSettings(s=>({...s, sound:!s.sound}))
    },
    toggleMusic() {
      if (!music) unlock()
      setSettings(s=>({...s, music:!s.music, volume:!s.music && !s.volume ? 35 : s.volume}))
    },
    setVolume(value:number) { setSettings(s=>({...s,volume:value})) },
    play: sound ? play : undefined,
  }
}

export type Sound = ReturnType<typeof useSound>
