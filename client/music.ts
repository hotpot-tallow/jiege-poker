// 夜猫慢拍 · an original 32-bar lounge loop. Times are in quarter notes.
// Each bar has a bass note, keyboard voicing and a sparse upper melody.
type Bar = [number, number[], [beat:number, note:number, length:number][]]
const changes: Bar[] = [
  [41, [53,57,60,64], [[.58,72,.4],[1,76,.9],[2.58,74,.54],[3,72,.8]]],
  [40, [52,55,59,64], [[.58,67,1.3],[2.58,71,.4],[3,72,.62]]],
  [38, [53,57,60,64], [[0,69,1.5],[2,65,.6],[2.58,67,.45],[3,69,.76]]],
  [43, [53,57,59,62], [[.58,71,.84],[1.58,67,1.7]]],
  [36, [52,55,59,62], [[0,64,.7],[.58,67,.5],[1,71,1.27],[3,74,.72]]],
  [45, [55,60,64,67], [[.58,72,1.4],[2.58,69,.43],[3,67,.7]]],
  [38, [53,57,60,64], [[0,65,1.22],[1.58,69,.58],[2.58,72,1.1]]],
  [43, [53,57,59,64], [[0,71,.69],[1,69,.66],[1.58,67,1.36]]],
  [46, [53,57,62,65], [[.58,74,.47],[1,77,1.15],[2.58,76,.56],[3,74,.82]]],
  [45, [55,60,64,67], [[.58,72,1.25],[2,69,.6],[2.58,67,.83]]],
  [43, [53,58,62,65], [[0,70,1.4],[1.58,74,.7],[2.58,77,1.07]]],
  [36, [52,58,62,67], [[.58,76,.7],[1.58,74,.64],[2.58,70,1.2]]],
  [41, [53,57,60,64], [[0,69,.66],[.58,72,.5],[1,76,1.25],[3,72,.44]]],
  [40, [52,55,59,62], [[.58,71,.84],[1.58,67,1.58]]],
  [38, [53,57,60,64], [[0,65,.64],[.58,67,.47],[1,69,1.2],[2.58,64,.8]]],
  [43, [53,57,59,62], [[0,62,1.1],[1.58,65,.83],[2.58,67,1.03]]],
]
const beat = 60 / 82

export function startMusic(ctx:AudioContext) {
  const master = ctx.createGain()
  master.gain.value = 0
  master.connect(ctx.destination)
  // A short stereo reflection softens the electric piano.
  const keys = ctx.createStereoPanner(), reflection = ctx.createDelay()
  const echo = ctx.createGain(), right = ctx.createStereoPanner()
  keys.pan.value = -.16
  right.pan.value = .4
  reflection.delayTime.value = beat * .75
  echo.gain.value = .14
  keys.connect(master)
  keys.connect(reflection).connect(echo).connect(right).connect(master)
  const wave = (partials:number[]) => ctx.createPeriodicWave(new Float32Array(partials.length), partials)
  const piano = wave([0,1,.21,.12,.035,.02])
  const bass = wave([0,1,.52,.27,.12,.06,.04])
  const bell = wave([0,1,.08,0,.075,0,0,.012])
  const brush = ctx.createBuffer(1, Math.floor(ctx.sampleRate*.24), ctx.sampleRate)
  const samples = brush.getChannelData(0)
  let last = 0
  for (let i=0; i<samples.length; i++) {
    const v = Math.random()*2-1
    samples[i] = (v-last)*Math.exp(-6*i/samples.length)
    last = v
  }

  function note(at:number, pitch:number, duration:number, timbre:PeriodicWave, gain:number) {
    const osc = ctx.createOscillator(), amp = ctx.createGain()
    const stop = at + beat*duration
    osc.setPeriodicWave(timbre)
    osc.frequency.value = 440*2**((pitch-69)/12)
    amp.gain.setValueAtTime(0, at)
    amp.gain.linearRampToValueAtTime(gain, at+.012)
    amp.gain.exponentialRampToValueAtTime(gain*.24, stop)
    amp.gain.exponentialRampToValueAtTime(.00001, stop+.13)
    osc.connect(amp).connect(timbre===bass ? master : keys)
    osc.start(at)
    osc.stop(stop+.14)
  }
  function brushHit(at:number, accent:boolean) {
    const hit = ctx.createBufferSource(), level = ctx.createGain()
    hit.buffer = brush
    hit.playbackRate.value = accent ? .38 : .76
    level.gain.value = accent ? .021 : .009
    hit.connect(level).connect(master)
    hit.start(at)
  }

  let bar = 0, next = ctx.currentTime+.04
  function schedule() {
    if (ctx.state!=='running') return
    // Skip past time after a long browser stall, never play a burst of queued notes.
    next = Math.max(next,ctx.currentTime+.02)
    if (next>ctx.currentTime+1) return
    const [root, chord, melody] = changes[bar % changes.length]
    const quiet = bar>=changes.length && bar%4<2
    note(next, root, 1.65, bass, .135)
    note(next+beat*2, root+(bar%2 ? 7 : 12), 1.28, bass, .092)
    const hits = bar%2 ? [.58,2.58] : [0,1.58,3]
    hits.forEach((offset,i) => chord.forEach((pitch,j) =>
      note(next+offset*beat+j*.012, pitch, i ? .86 : 1.36, piano, i ? .032 : .049)))
    if (!quiet) {
      for (const [offset,pitch,length] of melody) note(next+offset*beat,pitch,length,bell,.079)
    }
    for (let i=0; i<4; i++) {
      if (i%2) brushHit(next+beat*i,true)
      brushHit(next+beat*(i+.58),false)
    }
    next += 4*beat
    bar = (bar+1)%(changes.length*2)
  }
  schedule()
  const timer = window.setInterval(schedule, 350)
  return {
    volume(value:number) { master.gain.setTargetAtTime(value/100, ctx.currentTime, .04) },
    stop() {
      window.clearInterval(timer)
      master.gain.setTargetAtTime(0, ctx.currentTime, .012)
      window.setTimeout(()=>master.disconnect(), 100)
    },
  }
}
