import { memo } from 'react'
import { Paper, Stack } from './Art'

function Lettering() {
  return <h1 aria-label="杰哥扑克">
    <svg viewBox="0 0 466 124" role="img" aria-label="杰哥扑克">
      <defs>
        <linearGradient id="foil" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#fff5c2"/><stop offset=".28" stopColor="#ffdf81"/><stop offset=".51" stopColor="#ffca58"/>
          <stop offset=".53" stopColor="#ffaa36"/><stop offset="1" stopColor="#ffdb76"/>
        </linearGradient>
        <g id="letters" transform="translate(18 6) skewX(-8)" fillRule="evenodd">
          <path d="M45 2h18v12h42v15H75q9 12 33 18l-8 16Q78 56 63 37v29H45V38Q29 57 8 63L2 47q22-5 34-18H5V14h40ZM14 68l17 5-12 30-18-6ZM35 73l16-3 6 29-18 4ZM59 73l16-5 10 28-17 6ZM82 73l15-7 14 28-16 8Z"/>
          <path transform="translate(116)" d="M3 4h101v14h-9v29H77V18H3ZM11 21h57v26H11ZM28 31v6h23v-6ZM1 50h105v14H96v28q0 10-11 10H65l-4-13h15q2 0 2-2V64H1ZM9 67h59v27H26v5H9ZM26 78v6h26v-6Z"/>
          <path transform="translate(229)" d="M21 2h18v17h13v16H39v13l14-4v16l-14 5v26q0 11-12 11H10L5 86h13q3 0 3-3V70L3 75 1 57l20-5V35H3V19h18ZM58 2h19v28l6-7 28 23-12 16-22-20v60H58Z"/>
          <path transform="translate(345)" d="M44 2h19v10h42v15H63v6h33v38H73v12q0 4 5 4h7q4 0 5-3l1-10 16 4-2 14q-1 10-14 10H68q-13 0-13-11V71H45q-2 24-36 33L0 89q22-4 26-18H11V33h33v-6H2V12h42ZM29 47v10h49V47Z"/>
        </g>
      </defs>
      <g strokeLinejoin="round">
        <use href="#letters" y="6" stroke="#241410" strokeWidth="9" fill="#241410"/>
        <use href="#letters" y="5" stroke="#8a4519" strokeWidth="4" fill="#8a4519"/>
        <use href="#letters" stroke="#42271a" strokeWidth="6" fill="#42271a"/>
        <use href="#letters" stroke="#ffed9f" strokeWidth="2.6" fill="url(#foil)"/>
      </g>
      <path d="M110 4l2 9 8 3-8 2-2 10-2-10-9-2 9-3zm221 66 2 8 7 2-7 2-2 8-2-8-7-2 7-2z" fill="white"/>
    </svg>
  </h1>
}

function Mascot() {
  return <svg className="mascot" viewBox="0 0 800 360" aria-hidden="true">
    <defs>
      <linearGradient id="fur" x1=".45" y1=".1" x2=".7" y2=".92">
        <stop stopColor="#526078"/><stop offset=".45" stopColor="#32374d"/><stop offset="1" stopColor="#191828"/>
      </linearGradient>
      <linearGradient id="shadesGlass" x2=".2" y2="1">
        <stop stopColor="#292d44"/><stop offset=".7" stopColor="#0c1021"/><stop offset="1" stopColor="#261f2f"/>
      </linearGradient>
      <linearGradient id="bow" x2=".4" y2="1">
        <stop stopColor="#ff7850"/><stop offset=".5" stopColor="#de3532"/><stop offset="1" stopColor="#871725"/>
      </linearGradient>
      <linearGradient id="brim" x2=".2" y2="1">
        <stop stopColor="#ffdb87"/><stop offset=".32" stopColor="#ce8337"/><stop offset=".65" stopColor="#7f3b15"/><stop offset="1" stopColor="#ffd76d"/>
      </linearGradient>
      <g id="glasses">
        <path d="M-110-14q48-10 101 3l-2 19q-4 44-51 36-29-3-36-41l-11-2z" fill="url(#shadesGlass)" stroke="#141321" strokeWidth="8"/>
        <path d="M-110-14q48-10 101 3l-2 19q-4 44-51 36-29-3-36-41l-11-2z" fill="none" stroke="url(#brim)" strokeWidth="4"/>
        <path d="m-68-12 12 0-31 32-4-8zm24 1 22 3-46 46q-9-2-13-8Z" fill="#7589a0" opacity=".6"/>
        <path d="M-104-10Q-76-16-17-9" fill="none" stroke="#ffedaf" strokeWidth="2"/>
        <circle cx="-102" cy="-7" r="2" fill="#fff"/>
      </g>
      <g id="paw" stroke="#151520" strokeWidth="5" strokeLinejoin="round">
        <path d="M-40 6Q-51-35-7-42 32-48 44-8q9 26-17 28l-9 1Q1 30-12 23q-25 2-28-17Z" fill="url(#fur)"/>
        <path d="M-37-10Q-29-35-7-35q21-3 38 15" fill="none" stroke="#929198" strokeWidth="3"/>
        <path d="M-11 23q-6-5-3-17m34 14q4-6 1-17" strokeLinecap="round" fill="none" strokeWidth="4"/>
      </g>
      <path id="spark" d="M0-17Q1-1 12 0 1 1 0 17-1 1-12 0-1-1 0-17" fill="#ffe390"/>
    </defs>
    <g transform="translate(400 215)" stroke="#f9c774" fill="none">
      <circle r="191" strokeWidth="2" opacity=".45"/><circle r="181" strokeWidth="1" opacity=".6"/>
      {Array.from({length:39}, (_,i)=><path key={i} d={i%2?'M0-175v10':'M0-175v26'} opacity=".45" strokeWidth="2" transform={`rotate(${i*5-95})`}/>)}
    </g>
    <ellipse cx="406" cy="285" rx="284" ry="44" fill="#041b1c" opacity=".65" style={{filter:'blur(13px)'}}/>
    <g stroke="#100e1c" strokeLinejoin="round" strokeWidth="6">
      <path d="M222 277Q254 168 400 190T567 278q-169 40-345-1" fill="url(#fur)"/>
      <path d="M319 211 351 291 453 291 477 215Z" fill="#fff3cb"/>
      <path d="M318 201 365 294 289 259 308 243 287 235ZM478 201 431 294 507 259 488 243 509 235Z" fill="#475268"/>
      <path d="M398 257Q318 211 337 274q1 10 14 10l47-16 48 16q13 0 14-10 19-63-62-17Z" fill="url(#bow)" strokeWidth="4"/>
      <rect x="383" y="246" width="31" height="31" rx="10" fill="url(#bow)" strokeWidth="4"/>
    </g>
    <g transform="translate(396 137) rotate(4)" strokeLinejoin="round">
      <path d="M-109-12q-11-64 3-99 6-11 20-1l56 38q29-6 63 0l57-37q14-9 19 2 13 43 2 99 13 19 16 45l-12-3 10 18Q99 96 4 99q-89 0-125-45l7-18-15 5q3-31 20-53Z" fill="url(#fur)" stroke="#100f1b" strokeWidth="10"/>
      <path d="M-111-19q-9-61 7-91 4-6 18 1l53 39Q-4-77 34-70l56-38q13-7 16 0 12 35 4 83" fill="none" stroke="url(#brim)" strokeWidth="5"/>
      <path d="M-95-38q-9-16-3-54l45 31zM97-38q8-30 1-54L56-61Z" fill="#e58369" stroke="#221b2a" strokeWidth="5"/>
      <path d="M-89-31q4-31 50-34l-22 18 39-21 19 1-22 19 42-17 10 2-9 12 20-6q30 3 48 25Q19-56-89-31Z" fill="#788096" opacity=".58"/>
      <path d="M-72 78q6-27 44-34l28-36 29 36q41 7 45 34Q18 108-72 78" fill="#ffedc2"/>
      <path d="M-23-6q24-15 46 0" stroke="#171423" strokeWidth="12" fill="none"/>
      <use href="#glasses"/><use href="#glasses" transform="scale(-1 1)"/>
      <path d="M-13 34Q-16 29 0 29t13 5Q7 45 0 45T-13 34Z" fill="#f38977" stroke="#301628" strokeWidth="4"/>
      <path d="M-22 60Q0 69 22 57 0 96-22 60Z" fill="#c1464e"/>
      <path d="M-29 56Q-16 66 0 47q15 20 31 6M-27 59Q-3 95 24 60" stroke="#2c1a24" strokeWidth="4" strokeLinecap="round" fill="none"/>
      <path d="M-69 52l-77-7m78 17-67 12M69 52l77-7M68 62l67 12" stroke="#ffeba9" strokeWidth="3" strokeLinecap="round"/>
      <use href="#spark" x="83" y="-17"/>
    </g>
    <g className="fan">
      <svg x="185" y="113" width="111" height="155" transform="rotate(-38 241 268)"><Paper card="Qc"/></svg>
      <svg x="185" y="106" width="111" height="155" transform="rotate(-16 241 268)"><Paper card="Kh"/></svg>
      <svg x="185" y="114" width="111" height="155" transform="rotate(7 241 268)"><Paper card="As"/></svg>
    </g>
    <use href="#paw" transform="translate(241 268) rotate(-14)"/>
    <use href="#paw" transform="translate(465 286) rotate(6) scale(1.06)"/>
    <g transform="translate(522 193) scale(1.68)" style={{filter:'drop-shadow(1px 6px 4px #03151280)'}}>
      <Stack x={47} y={50} count={11} color="red"/><Stack x={8} y={59} count={6} color="blue"/>
      <Stack x={82} y={63} count={4} color="blue"/><Stack x={39} y={73} count={3} color="yellow"/>
    </g>
    <g transform="translate(121 285) scale(1.57)">
      <Stack x={0} y={0} count={3} color="red"/><Stack x={33} y={17} count={1} color="yellow"/>
    </g>
    <g className="glitter"><use href="#spark" x="139" y="133"/><use href="#spark" x="273" y="32"/><use href="#spark" x="621" y="91"/><use href="#spark" x="580" y="185"/><use href="#spark" x="305" y="281"/></g>
    <g fill="#efb954" opacity=".8">{[[83,184],[710,226],[242,73],[655,122],[572,77],[158,99],[94,220],[702,159],[363,314],[461,13],[531,22]].map(([x,y])=><circle key={x} cx={x} cy={y} r={2.7}/>)}</g>
  </svg>
}

export const Marquee = memo(function Marquee() {
  return <div className="marquee">
    <Lettering/>
    <div className="subtitle"><i/>无限注德州 <span>♦</span> 好友局<i/></div>
    <Mascot/>
  </div>
})
