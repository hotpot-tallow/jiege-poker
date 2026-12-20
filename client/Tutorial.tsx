import { useRef, useState } from 'react'
import type { Card } from '../shared/game'
import { Icon, Paper } from './Art'

const storageKey = 'jiege.tutorial.v1'
let seenInMemory = false

export function shouldShowTutorial(): boolean {
  if (seenInMemory) return false
  try {
    return localStorage.getItem(storageKey) !== 'done'
  } catch {
    return true
  }
}

export function markTutorialDone(): void {
  seenInMemory = true
  try {
    localStorage.setItem(storageKey, 'done')
  } catch { /* Private browsing may disable localStorage. */ }
}

const steps = [
  { id: 'flow', label: '1. 怎么赢' },
  { id: 'actions', label: '2. 按钮图解' },
  { id: 'ranks', label: '3. 牌型大小' },
  { id: 'tips', label: '4. 好友贴士' },
] as const

const ranks: { name: string; desc: string; cards: Card[]; highlight: number }[] = [
  { name: '皇家同花顺', desc: '同花色 10-J-Q-K-A，全场最大', cards: ['As', 'Ks', 'Qs', 'Js', 'Ts'], highlight: 5 },
  { name: '同花顺', desc: '同花色且连续 5 张（A-2-3-4-5 最小）', cards: ['9h', '8h', '7h', '6h', '5h'], highlight: 5 },
  { name: '四条（金刚）', desc: '4 张同点数 + 1 张任意牌', cards: ['Ad', 'Ah', 'Ac', 'As', 'Kd'], highlight: 4 },
  { name: '葫芦（满堂红）', desc: '3 张同点数 + 1 对，先比 3 张', cards: ['Kh', 'Kd', 'Kc', '9s', '9h'], highlight: 5 },
  { name: '同花', desc: '5 张花色相同，不要求连号', cards: ['As', 'Js', '8s', '5s', '2s'], highlight: 5 },
  { name: '顺子', desc: '5 张点数连续，花色不限', cards: ['Td', '9c', '8h', '7s', '6d'], highlight: 5 },
  { name: '三条', desc: '3 张同点数 + 2 张散牌', cards: ['Qc', 'Qh', 'Qd', '9s', '4c'], highlight: 3 },
  { name: '两对', desc: '2 组对子 + 1 张散牌', cards: ['Js', 'Jd', '8c', '8h', 'As'], highlight: 4 },
  { name: '一对', desc: '1 组对子 + 3 张散牌', cards: ['Th', 'Td', 'As', '7c', '3d'], highlight: 2 },
  { name: '高牌（乌龙）', desc: '无以上组合，比最大单牌', cards: ['Ah', 'Qd', '9c', '6s', '2h'], highlight: 1 },
]

function MiniCard({ card, active = true }: { card: Card; active?: boolean }) {
  return <span className={'tut-card' + (active ? ' active' : ' dim')}><Paper card={card}/></span>
}

function FlowPage() {
  return <div className="tut-page">
    <p className="tut-lead">无限注德州扑克（2–9 人）：用你的 <strong>2 张底牌</strong> + 桌面 <strong>5 张公共牌</strong>，任选 5 张拼成最强牌型赢走底池。</p>
    <div className="tut-diagram">
      <div className="tut-group mine-group">
        <div className="tut-tag">你的底牌 · 仅自己可见</div>
        <div className="tut-cards">
          <MiniCard card="As"/>
          <MiniCard card="Ks"/>
        </div>
      </div>
      <span className="tut-op" aria-hidden="true">+</span>
      <div className="tut-group board-group">
        <div className="tut-tag">公共牌 · 全员共享</div>
        <div className="tut-board-stages">
          <div>
            <div className="tut-cards">
              <MiniCard card="Qs"/>
              <MiniCard card="Js"/>
              <MiniCard card="4d" active={false}/>
            </div>
            <small>翻牌 3 张</small>
          </div>
          <div>
            <div className="tut-cards"><MiniCard card="Ts"/></div>
            <small>转牌</small>
          </div>
          <div>
            <div className="tut-cards"><MiniCard card="7c" active={false}/></div>
            <small>河牌</small>
          </div>
        </div>
      </div>
    </div>
    <div className="tut-combo">
      <span>示例 7 选 5：高亮 5 张凑出 <strong>皇家同花顺</strong></span>
    </div>
    <div className="tut-timeline" aria-label="每手发牌流程">
      <div><b>① 翻牌前</b><small>发 2 张底牌</small></div>
      <span aria-hidden="true">›</span>
      <div><b>② 翻牌圈</b><small>亮 3 张公牌</small></div>
      <span aria-hidden="true">›</span>
      <div><b>③ 转牌圈</b><small>亮第 4 张</small></div>
      <span aria-hidden="true">›</span>
      <div><b>④ 河牌圈</b><small>亮第 5 张摊牌</small></div>
    </div>
    <div className="tut-callout">
      <strong>不一定非要摊牌才赢！</strong> 每一轮都可以下注或加注，只要逼退所有对手都弃牌，你无需亮底牌就能直接拿走底池。
    </div>
  </div>
}

function ActionsPage() {
  return <div className="tut-page">
    <p className="tut-lead">每手先由庄家左侧两人强制放底注（大小盲），之后顺时针轮流行动。</p>
    <div className="tut-badges">
      <div className="tut-badge-row">
        <span className="tut-chip-d">D</span>
        <div><strong>庄家位</strong><small>每手顺时针轮换，翻牌后最后行动，最占信息优势</small></div>
      </div>
      <div className="tut-badge-row">
        <span className="tut-pill blind">盲注</span>
        <div><strong>小盲 / 大盲</strong><small>每手开局强制投入筹码，保证底池始终有筹码可抢</small></div>
      </div>
      <div className="tut-badge-row">
        <span className="tut-pill clock"><Icon id="timer"/>30s</span>
        <div><strong>行动倒计时</strong><small>超时未操作会自动过牌（免费时）或自动弃牌（需跟注时）</small></div>
      </div>
    </div>
    <h3>轮到你时，5 个常用操作</h3>
    <div className="tut-actions">
      <div className="tut-act"><span className="tut-btn fold">弃牌</span><div>放弃本手，之前投入不退，但不再多输</div></div>
      <div className="tut-act"><span className="tut-btn call">过牌</span><div>前面没人下注时免费看下一张牌，不花筹码</div></div>
      <div className="tut-act"><span className="tut-btn call">跟注</span><div>补齐到当前最高下注额，继续留在牌局</div></div>
      <div className="tut-act"><span className="tut-btn raise">加注</span><div>提高本轮总下注额（含本轮已投筹码）给对手施压</div></div>
      <div className="tut-act"><span className="tut-btn allin">全下</span><div>押上全部剩余筹码，筹码较少也能按比例争主池</div></div>
    </div>
  </div>
}

function RanksPage() {
  return <div className="tut-page">
    <p className="tut-lead">牌型从大到小排列（高亮牌为关键牌型）。<strong>花色不分大小</strong>，完全同牌力平分底池。</p>
    <ol className="tut-ranks">
      {ranks.map((item, idx) => <li key={item.name} className="tut-rank-item">
        <div className="tut-rank-meta">
          <span className="tut-rank-no">{idx + 1}</span>
          <div>
            <strong>{item.name}</strong>
            <small>{item.desc}</small>
          </div>
        </div>
        <div className="tut-rank-cards">
          {item.cards.map((card, i) => <MiniCard key={card} card={card} active={i < item.highlight}/>)}
        </div>
      </li>)}
    </ol>
  </div>
}

function TipsPage() {
  return <div className="tut-page">
    <p className="tut-lead">好友局专属规则，3 条贴士开黑不迷路：</p>
    <div className="tut-tips">
      <div className="tut-tip">
        <span className="tut-tip-icon">📱</span>
        <div>
          <strong>切屏保留座位和房主身份</strong>
          <p>回到原标签页可恢复牌局，倒计时照常进行。房主主动点「离开房间」才会移交权限。离桌会弃牌，已全下则照常结算。</p>
        </div>
      </div>
      <div className="tut-tip">
        <span className="tut-tip-icon">🪙</span>
        <div>
          <strong>筹码用完请房主补码</strong>
          <p>第一手开局前入座自动领初始筹码；开局后新入座或输光筹码，请房主在两手之间点「成员管理」发码或补码。</p>
        </div>
      </div>
      <div className="tut-tip">
        <span className="tut-tip-icon">🏆</span>
        <div>
          <strong>随时查战绩 & 牌型图鉴</strong>
          <p>点顶栏「战绩」可看每人总带入与净盈亏；打牌中途忘了牌型大小，随时点顶栏「教程」按钮就能翻看图鉴。</p>
        </div>
      </div>
    </div>
    <div className="tut-legal">仅供好友娱乐，所有虚拟筹码均无现金价值。</div>
  </div>
}

export function Tutorial({ onboarding = false, close, initialStep = 0 }: {
  onboarding?: boolean
  close: () => void
  initialStep?: number
}) {
  const [step, setStep] = useState(initialStep)
  const bodyRef = useRef<HTMLDivElement>(null)
  const finish = () => {
    markTutorialDone()
    close()
  }
  const go = (next: number) => {
    setStep(next)
    bodyRef.current?.scrollTo({ top: 0 })
  }
  const last = step === steps.length - 1
  return <div className="tutorial">
    {onboarding && <div className="tut-banner">
      <span>首次来玩？1 分钟看懂德州规则</span>
      <button type="button" className="tut-skip-link" onClick={finish}>我是老手，直接跳过 ›</button>
    </div>}
    <nav className="tut-tabs" aria-label="教程步骤">
      {steps.map((item, i) => (
        <button key={item.id} type="button" aria-current={step === i ? 'step' : undefined}
          className={step === i ? 'active' : ''} onClick={() => go(i)}>{item.label}</button>
      ))}
    </nav>
    <div className="tut-body" ref={bodyRef}>
      {step === 0 && <FlowPage/>}
      {step === 1 && <ActionsPage/>}
      {step === 2 && <RanksPage/>}
      {step === 3 && <TipsPage/>}
    </div>
    <div className="tut-foot">
      {step === 0 ? (
        <button type="button" className="secondary" onClick={finish}>
          {onboarding ? '老手跳过' : '关闭'}
        </button>
      ) : (
        <button type="button" className="secondary" onClick={() => go(step - 1)}>上一步</button>
      )}
      {last ? (
        <button type="button" className="primary gold" onClick={finish}>
          {onboarding ? '学会了，开始游戏' : '我知道了'}
        </button>
      ) : (
        <button type="button" className="primary gold" onClick={() => go(step + 1)}>下一步 ›</button>
      )}
    </div>
  </div>
}
