// Exercise the compiled app at a loopback-only random port with an in-memory DB.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import jsQR from 'jsqr'
import { listen, project } from '../app/http.js'
import { attachRooms } from '../server/index.js'

const dir = join(project, 'output/playwright')
mkdirSync(dir, { recursive: true })
const executablePath = [
  process.env.CHROME_PATH, chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
].find(file => file && existsSync(file))
if (!executablePath) throw new Error('找不到 Chrome 或 Edge，请设置 CHROME_PATH。')
const browser = await chromium.launch({ executablePath, headless: true })
const table = await listen(0, () => null, process.env.JIEGE_TEST_DIST)
const stopRooms = attachRooms(table.io, { dbPath: ':memory:', inviteBase: () => null })
const errors: string[] = []
const password = 'demo-test'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const hole = (page: Page) => page.locator('.hole svg[role=img]').evaluateAll(els => els.map(el => el.ariaLabel))
async function snap(page: Page, name: string) {
  await page.screenshot({ path: join(dir, name + '.png'), animations: 'disabled' })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
}
async function open(width: number, height: number, link = table.address, skipTutorial = true) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 })
  page.setDefaultTimeout(7000)
  if (skipTutorial) {
    await page.addInitScript(() => {
      if (location.protocol==='http:') localStorage.setItem('jiege.tutorial.v1', 'done')
    })
  }
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await page.goto(link)
  assert.match(await page.title(), /杰哥扑克/)
  await page.getByText('已连接', { exact: true }).waitFor({ state: 'attached' })
  return page
}
async function identify(page: Page, name: string) {
  await page.locator('input[name=name]').fill(name)
  await page.locator('input[name=password]').fill(password)
}
async function duplicate(page: Page) {
  // A same-origin opener copies sessionStorage, like duplicating a browser tab.
  const tab = page.waitForEvent('popup')
  await page.evaluate(() => { window.open(location.href, '_blank') })
  const copy = await tab
  copy.setDefaultTimeout(7000)
  copy.on('pageerror', e => errors.push(e.message))
  await copy.getByText('已连接', { exact: true }).waitFor({ state: 'attached' })
  return copy
}
async function verifyCode(page: Page, link: string) {
  const code = await page.getByAltText('邀请二维码').evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    return { data: [...ctx.getImageData(0, 0, canvas.width, canvas.height).data], side: canvas.width }
  })
  assert.equal(jsQR(new Uint8ClampedArray(code.data), code.side, code.side)?.data, link)
}
async function readInvite(page: Page) {
  await button(page, '邀请好友').click()
  const link = await page.getByLabel('邀请链接', { exact: true }).inputValue()
  assert.equal(new URL(link).origin, table.address)
  assert.match(new URL(link).search, /^\?room=\d{6}$/)
  await verifyCode(page, link)
  await button(page, '关闭').click()
  return link
}

try {
  // First-time beginner tutorial auto-popup & veteran skip check (desktop + mobile)
  const newcomer = await open(390, 844, table.address, false)
  await newcomer.getByRole('heading', { name: '新手教程' }).waitFor()
  await snap(newcomer, 'phone-tutorial-1')
  await button(newcomer, '3. 牌型大小').click()
  await newcomer.getByText('皇家同花顺', { exact: true }).waitFor()
  await snap(newcomer, 'phone-tutorial-ranks')
  await newcomer.getByRole('button', { name: /我是老手，直接跳过/ }).click()
  await newcomer.getByRole('heading', { name: '新手教程' }).waitFor({ state: 'hidden' })
  await newcomer.reload()
  await newcomer.getByText('已连接', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await newcomer.getByRole('heading', { name: '新手教程' }).count(), 0)
  await newcomer.close()

  const host = await open(1440, 900)
  await snap(host, 'desktop-home')
  const lobbyCopy = await duplicate(host)
  await button(host, '创建房间').click()
  await identify(host, '杰哥')
  await host.locator('select[name=maxPlayers]').selectOption({ label: '9 人' })
  await host.locator('select[name=seconds]').selectOption({ label: '60 秒' })
  await button(host, '确认创建').click()
  await button(host, '开始游戏').waitFor()
  const invitation = await readInvite(host)
  await host.reload()
  await button(host, '开始游戏').waitFor()
  assert.equal(host.url(), invitation)
  await lobbyCopy.close()
  const roomCopy = await duplicate(host)
  const room = new URL(invitation).searchParams.get('room')
  assert.equal(await roomCopy.locator('input[name=room]').inputValue(), room)
  assert.equal(await roomCopy.evaluate(() => sessionStorage.getItem('jiege.seat')), null)
  await identify(roomCopy, '临时牌友')
  await button(roomCopy, '确认加入').click()
  await roomCopy.locator('.seat.mine').waitFor()
  await roomCopy.goto('about:blank')
  await host.locator('.seat.offline').waitFor()
  await button(host, '成员管理').click()
  await host.locator('dialog .member').filter({hasText:'临时牌友'}).getByText('移出').click()
  await button(host, '确认移出').click()
  await host.locator('dialog .member').first().waitFor()
  await button(host, '关闭').click()
  await roomCopy.goto(invitation)
  await roomCopy.locator('dialog .feedback').filter({hasText:'会话已失效'}).waitFor()
  assert.equal(roomCopy.url(), invitation)
  assert.equal(await roomCopy.locator('input[name=room]').inputValue(), room)
  assert.equal(await roomCopy.evaluate(() => sessionStorage.getItem('jiege.seat')), null)
  await roomCopy.close()
  table.io.emit('invitation', { status: 'checking' })
  await button(host, '邀请好友').click()
  await host.getByText(/正在验证外网链接/).waitFor()
  assert.equal(await host.getByAltText('邀请二维码').count(), 0)
  table.io.emit('invitation', { status: 'ready', url: 'https://example.invalid', fixed: true })
  const publicLink = host.getByLabel('邀请链接', { exact: true })
  await publicLink.waitFor()
  assert.equal(await publicLink.inputValue(), invitation.replace(table.address, 'https://example.invalid'))
  await button(host, '固定大厅').click()
  assert.equal(await publicLink.inputValue(), 'https://example.invalid/')
  await button(host, '复制固定大厅链接').waitFor()
  await verifyCode(host, 'https://example.invalid/')
  await button(host, '邀请进房').click()
  assert.equal(await publicLink.inputValue(), invitation.replace(table.address, 'https://example.invalid'))
  await verifyCode(host, invitation.replace(table.address, 'https://example.invalid'))
  table.io.emit('invitation', { status: 'ready', url: 'https://example.invalid', fixed: true, directUrl: 'https://demo.r1.cpolar.top' })
  await button(host, '国内直连进房').waitFor()
  assert.equal(await publicLink.inputValue(), invitation.replace(table.address, 'https://demo.r1.cpolar.top'))
  await button(host, '固定大厅').click()
  assert.equal(await publicLink.inputValue(), 'https://example.invalid/')
  table.io.emit('invitation', { status: 'unavailable' })
  await host.getByText(/外网通道未连接/).waitFor()
  await button(host, '关闭').click()
  table.io.emit('invitation', { status: 'ready', url: table.address })
  const guest = await open(390, 844)
  await snap(guest, 'phone-home')
  // Reproduce the creator disappearing before anyone else joins.
  await host.goto('about:blank')
  await button(guest, '背景音乐').click()
  assert.equal(await button(guest, '背景音乐').getAttribute('aria-pressed'), 'true')
  await guest.goto(invitation)
  await identify(guest, '小鱼')
  await button(guest, '确认加入').click()
  await guest.getByText('等待房主回来').waitFor()
  assert.equal(await button(guest, '开始游戏').count(), 0)
  await button(guest, '房间聊天').click()
  const guestText = guest.getByLabel('聊天内容')
  await guestText.fill('   ')
  assert(await button(guest, '发送').isDisabled())
  await guestText.fill('刚进来，等你开桌 👋')
  await guestText.press('Enter')
  await guest.locator('.chat-item.own').waitFor()
  await host.goto(invitation)
  await button(host, '开始游戏').waitFor()
  await host.locator('.chat-toggle b').filter({ hasText:'1' }).waitFor()
  await button(host, '房间聊天').click()
  await host.getByText('刚进来，等你开桌 👋').waitFor()
  await host.getByLabel('聊天内容').fill('回来啦！再等一位朋友')
  await button(host, '发送').click()
  await guest.getByText('回来啦！再等一位朋友').waitFor()
  await snap(guest, 'phone-chat')
  await snap(host, 'desktop-chat')
  await button(host, '关闭').click()
  assert.equal(await host.locator('.chat-toggle b').count(), 0)
  await button(guest, '关闭').click()
  await button(guest, '牌桌菜单').click()
  const menu = guest.locator('dialog')
  const bgm = menu.getByRole('button', {name:'背景音乐', exact:true})
  assert.equal(await bgm.getAttribute('aria-pressed'), 'true')
  const level = menu.getByLabel('背景音乐音量')
  await level.press('Home')
  await level.press('ArrowRight')
  assert.equal(await level.inputValue(), '1')
  await level.press('End')
  await button(guest, '音效').click()
  await snap(guest, 'phone-sound')
  await bgm.click()
  assert.equal(await button(guest, '音效').getAttribute('aria-pressed'), 'true')
  await button(guest, '音效').click()
  await button(guest, '关闭').click()
  await button(guest, '分享房间').waitFor()
  // Also verify foreground sync probe recovers smoothly without disconnecting
  await guest.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await guest.waitForTimeout(1600)
  await guest.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await guest.waitForTimeout(300)
  assert.equal(await guest.getByText('正在重连…').count(), 0)
  const observer = await open(728, 820, invitation)
  await identify(observer, '兔子')
  await observer.getByRole('checkbox').check()
  await button(observer, '旁观牌局').click()
  await observer.getByText('正在旁观').waitFor()
  await button(host, '开始游戏').click()
  await guest.locator('.hole').waitFor()
  await host.locator('#call:enabled').waitFor()
  const first = await hole(host), second = await hole(guest)
  assert.equal(new Set([...first,...second]).size, 4)
  assert.deepEqual(await hole(observer), [])
  let resumes = 0
  table.io.once('connection', socket => {
    socket.use(([event, command, ack], next) => {
      if (event === 'command' && command.type === 'resume') {
        resumes++
        if (resumes === 1) return ack({ ok: false, error: '入房请求过多，请稍后重试。', retryable: true })
        if (resumes === 2) return ack({ ok: false, error: '临时服务异常' })
      }
      next()
    })
  })
  await guest.reload()
  await guest.locator('.hole').waitFor()
  assert.equal(resumes, 3)
  assert.equal(await button(guest, '背景音乐').getAttribute('aria-pressed'), 'false')
  assert.deepEqual(await hole(guest), second)
  await guest.context().setOffline(true)
  await guest.getByText('正在重连…').waitFor()
  await guest.context().setOffline(false)
  await guest.getByText('正在重连…').waitFor({ state: 'hidden' })
  await host.locator('.seat.offline').waitFor({ state: 'hidden' })
  assert.deepEqual(await hole(guest), second)
  await button(guest, '房间聊天').click()
  assert.equal(await guest.locator('.chat-item').count(), 2)
  await guestText.fill('待会儿发')
  await host.locator('#call').click()
  await guest.locator('#call:enabled').click()
  await guest.locator('.board [role=img]').nth(2).waitFor()
  await button(guest, '房间聊天').click()
  assert.equal(await guestText.inputValue(), '待会儿发')
  await button(guest, '关闭').click()
  await snap(guest, 'phone-flop')
  await snap(host, 'desktop-flop')
  await button(guest, '½ 池').click()
  await guest.locator('#raise').click()
  await host.locator('#call:enabled').click()
  await guest.locator('.board [role=img]').nth(3).waitFor()
  await guest.locator('.presets button').filter({ hasText: '全下' }).click()
  await guest.locator('#raise').click()
  await host.locator('#call:enabled').click()
  for (const p of [host, guest, observer]) {
    await button(p, '查看本手结算').waitFor()
    assert.equal(await p.locator('#total').innerText(), '4,000')
  }
  await button(guest, '查看本手结算').click()
  await guest.getByText('摊牌手牌').waitFor()
  await snap(guest, 'phone-result')
  await button(guest, '关闭').click()
  await button(observer, '入座').click()
  await observer.locator('.seat.mine').waitFor()
  await observer.getByText('等待房主发码', { exact: true }).waitFor()
  await button(host, '成员管理').click()
  await host.locator('dialog .member').filter({ hasText: '小鱼' }).getByText('补码').click()
  await button(host, '确认补码').click()
  await host.locator('dialog .member').first().waitFor()
  await button(host, '关闭').click()
  for (const name of ['阿哲', '大熊', '小七', '阿福', '阿猫', '阿虎']) {
    const page = await open(728, 820, invitation)
    await identify(page, name)
    await button(page, '确认加入').click()
    await page.locator('.seat.mine').waitFor()
  }
  await button(host, '成员管理').click()
  await host.locator('dialog .member').filter({ hasText:'杰哥' }).getByText('补码').click()
  await button(host, '确认补码').click()
  await host.locator('dialog .member').nth(8).waitFor()
  const unfunded = host.getByRole('button', { name:'发码', exact:true })
  assert.equal(await unfunded.count(), 7)
  for (let i = 0; i < 7; i++) {
    await unfunded.first().click()
    await button(host, '确认发码').click()
    await host.locator('dialog .member').nth(8).waitFor()
  }
  assert.equal(await unfunded.count(), 0)
  await button(host, '关闭').click()
  await button(host, '下一手').click()
  await guest.getByText('翻牌前', {exact:true}).waitFor()
  assert.equal(await guest.locator('.seat[data-seat]').count(), 9)
  assert.equal(await guest.locator('.seat .pocket').count(), 8)
  await snap(guest, 'phone-nine')
  await snap(host, 'desktop-nine')
  await snap(observer, 'tablet-nine')
  await button(guest, '牌桌菜单').click()
  await button(guest, '离开房间').click()
  await guest.getByText(/离开将立即弃牌/).waitFor()
  await button(guest, '确认离开').click()
  await button(guest, '创建房间').waitFor()
  await button(host, '战绩').click()
  await host.getByText('小鱼（已离桌）', { exact: true }).waitFor()
  await button(host, '关闭').click()
  const connections: number[] = []
  const backoff = new Promise<void>(resolve => {
    function limitNext() {
      table.io.once('connection', socket => {
        connections.push(performance.now())
        if (connections.length === 3) return resolve()
        limitNext()
        socket.disconnect()
      })
    }
    limitNext()
  })
  await guest.reload()
  await Promise.race([backoff, guest.waitForTimeout(7000)])
  assert.equal(connections.length, 3)
  assert(connections[1] - connections[0] >= 480)
  assert(connections[2] - connections[1] >= 980)
  assert.deepEqual(errors, [])
  console.log('Browser checks passed: host retention, room chat, music settings, tab duplication, expired seats, invitations, spectator privacy, recovery, showdown, 9 funded seats, departure history and server backoff.')
} catch (error) {
  console.error(errors.slice(0, 4))
  throw error
} finally {
  await browser.close()
  stopRooms()
  await table.close()
}
