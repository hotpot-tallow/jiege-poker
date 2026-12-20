import { memo } from 'react'
import type { Card } from '../shared/game'

export const money = (n: number) => n.toLocaleString('en-US')
export const signed = (n: number) => (n > 0 ? '+' : '') + money(n)
export function Art({ id, className }: { id: string; className?: string }) {
  return <svg aria-hidden="true" className={className}><use href={'#' + id} /></svg>
}

const lines = {
  chat: 'M7 18.5 3 21l.9-5A9 9 0 0 1 2 10.8C2 5.8 6.4 2 12 2s10 3.8 10 8.8-4.4 8.8-10 8.8a12 12 0 0 1-5-1.1ZM7.7 11h.2m4 0h.2m4 0h.2',
  send: 'M21.5 2.5 15 21l-4.1-7.9L3 9zM11 13 21 3',
  music: 'M9 17.5V6l12-3v12M9 9.5l12-3M9 17.5a3.5 2.7-15 1 1-7 1.6 3.5 2.7-15 1 1 7-1.6ZM21 15a3.5 2.7-15 1 1-7 1.6 3.5 2.7-15 1 1 7-1.6Z',
  menu: 'M3 5h18M3 12h18M3 19h18',
  group: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21q0-7 8-7t8 7M17 4q6 4 0 7m2 4q3 2 3 5',
  smile: 'M12 2a10 10 0 1 0 .01 0ZM8 14q4 6 8 0M9 9v1m6-1v1',
  rules: 'M12 6Q9 3 2 4v15q7-1 10 2 3-3 10-2V4q-7-1-10 2v15',
  exit: 'M10 4H4v16h6M10 12h12m-5-5 5 5-5 5',
  create: 'M5 2h14q3 0 3 3v14q0 3-3 3H5q-3 0-3-3V5q0-3 3-3ZM6.5 12h11M12 6.5v11',
  join: 'M13 3h7q1 0 1 1v16q0 1-1 1h-7M2 12h13m-5-5 5 5-5 5',
  crown: 'M3 17 2 6l6 5 4-8 4 8 6-5-1 11H3Zm2 4h14',
  trophy: 'M6 3h12v5q0 7-6 7T6 8ZM6 5H2q0 7 5 7m11-7h4q0 7-5 7m-5 3v5m-5 1h10',
  copy: 'M8 8h13v13H8zM4 16H3V3h13v1',
  timer: 'M12 5a8.5 8.5 0 1 0 .01 0ZM9 2h6m-3 7v5l3 1',
  eye: 'M2 12Q12-4 22 12 12 28 2 12ZM12 9a3 3 0 1 0 .01 0Z',
  muteEye: 'm3 3 18 18M7 7l-5 5q7 10 14 6M10 5q7-2 12 7l-3 4',
}
export function Icon({ id }: { id: string }) {
  if (id in lines) return <svg aria-hidden="true" className="icon" viewBox="0 0 24 24"><path d={lines[id as keyof typeof lines]}/></svg>
  return <Art id={id} className="icon"/>
}

export function RoomLights() {
  return <>
    <div className="wall" aria-hidden="true"><svg><rect width="100%" height="100%" fill="url(#wallpaper)" /></svg></div>
    <div className="lamp"><Art id="lamp" /></div><div className="lamp right"><Art id="lamp" /></div>
  </>
}
const Grain = () => <svg aria-hidden="true" className="grain"><rect width="100%" height="100%" filter="url(#noise)" /></svg>
export const Table = memo(function Table() {
  return <div className="table" aria-hidden="true">
    <div className="leather"><Grain /></div>
    <div className="cloth"><svg className="felt-design"><rect width="100%" height="100%" fill="url(#felt)" /></svg><Grain /><div className="linework" /></div>
  </div>
})

const suits = { s: 'spade', h: 'heart', c: 'club', d: 'diamond' }
const suitNames = { s: '黑桃', h: '红桃', c: '梅花', d: '方块' }
export function cardName(card: Card) {
  return suitNames[card[1] as keyof typeof suits] + (card[0] === 'T' ? '10' : card[0])
}

export const Paper = memo(function Paper({ card }: {card?: Card}) {
  if (!card) return <Art id="back" />
  const value = card[0], suit = suits[card[1] as keyof typeof suits]
  const ink = card[1] === 'd' || card[1] === 'h' ? '#d12a38' : '#131c29'
  const pip = (x: number, y: number, d: number, flip = false) =>
    <g key={x + '-' + y} transform={`translate(${x} ${y}) rotate(${flip ? 180 : 0})`}>
      <use href={'#'+suit} x={-d/2} y={-d*.55} width={d} height={d*1.1} fill={ink}/>
    </g>
  const corner = <g><text x="13" y="25" textAnchor="middle" fill={ink} fontFamily="Arial,sans-serif" fontSize={value === 'T' ? 20 : 25} fontWeight="bold">{value === 'T' ? '10' : value}</text>{pip(13,36,14)}</g>
  function face() {
    if (value === 'Q' || value === 'K') return <use href={'#royal'+value} transform="translate(7 0) scale(.86 1)"/>
    if (value === 'A' || value === 'J') return <>
      {pip(50,70,value === 'J' ? 48 : 59)}
      <use href="#mark" x={38} y={59} width={24} height={24} color="#ffdf91"/>
      {value === 'J' && <path d="m35 45-3-16 11 6 7-12 7 12 11-6-3 16z" fill="url(#gold)" stroke="#774315"/>}
    </>
    const n = value === 'T' ? 10 : Number(value)
    const rows = n < 4 ? [21,119] : n <= 5 ? [24,116] : n < 9 ? [23,70,117] : [22,53,87,118]
    return <>
      {rows.flatMap(y => (n < 4 ? [50] : [34,66]).map(x => pip(x,y,n<4?25:n<9?21:18.8,y>70)))}
      {[3,5,9].includes(n) && pip(50,70,21)}
      {[7,8,10].includes(n) && pip(50,n===10?38:46,20)}
      {[8,10].includes(n) && pip(50,n===10?102:94,20,true)}
    </>
  }
  return <svg viewBox="0 0 100 140" role="img" aria-label={cardName(card)}>
    <rect width="100" height="140" rx="9" fill="url(#paper)"/>
    {face()}{corner}<g transform="rotate(180 50 70)">{corner}</g>
  </svg>
})
export function PlayingCard({card, best}: {card?: Card; best?: boolean}) {
  return card ? <div className={'card deal' + (best ? ' best' : '')}><Paper card={card}/></div> :
    <div className="card unturned"><svg viewBox="0 0 100 96"><use href="#mark"/></svg></div>
}

const palettes = {
  red: ['#df3636','#8a181c','#ff9d82'],
  blue: ['#2673c0','#102b5f','#97caff'],
  yellow: ['#f9bc36','#b16419','#fff1a2'],
}
export function Stack({ x, y, count, color }: { x: number; y: number; count: number; color: keyof typeof palettes }) {
  const [main, dark, light] = palettes[color]
  return <g>{Array.from({length:count}, (_,i) => <g key={i} transform={`translate(${x} ${y-i*5}) scale(1 .49)`}>
    <circle cy="7" r="22" fill={dark} stroke="#210d08" strokeWidth="2"/>
    <circle cy="6" r="19" stroke={light} strokeWidth="6" strokeDasharray="7 7.92" fill="none"/>
    <circle r="22" fill={main} stroke={dark} strokeWidth="1.4"/>
    <circle r="18.2" fill="none" stroke="#fff3d5" strokeWidth="7" strokeDasharray="6.7 7.6"/>
    <circle r="12" fill={dark} stroke={light} strokeWidth="2"/><circle r="9" fill={main}/>
    <path d="M-21-7Q-4-30 17-13" stroke="#fff5d4" opacity=".8" fill="none" strokeWidth="1.8"/>
  </g>)}</g>
}
export const Chips = memo(function Chips() {
  return <svg viewBox="0 0 114 80" aria-hidden="true">
    <Stack x={28} y={53} count={5} color="red"/><Stack x={63} y={46} count={7} color="blue"/>
    <Stack x={89} y={60} count={4} color="red"/><Stack x={49} y={65} count={3} color="yellow"/>
  </svg>
})
