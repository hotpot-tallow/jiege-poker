import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { attachRooms } from '../server/index.js'
import { listen, project } from './http.js'
import { prepareBinary, connectTunnel, checkRoute } from './cloudflared.js'
import { prepareCpolar, connectCpolar, resolveCpolarConfig } from './cpolar.js'
import { connectLobby } from './lobby.js'
import type { Invitation } from '../shared/protocol.js'

const online = process.argv.includes('--online')
const open = process.argv.includes('--open') && process.env.JIEGE_NO_OPEN !== '1'
const tunnelArg = process.argv.find(arg => arg.startsWith('--tunnel='))?.slice('--tunnel='.length)
const tunnelPref = (tunnelArg || process.env.JIEGE_TUNNEL || 'auto').toLowerCase()
const port = Number(process.env.PORT ?? 3000)
const data = join(project, '.local')

async function main() {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 端口无效。')
  await mkdir(data, { recursive: true })
  const lifetime = new AbortController()
  let publicUrl: string | null = null
  let invitation: Invitation | undefined = online ? { status: 'checking' } : undefined
  const table = await listen(port, () => publicUrl)
  const inviteBase = () => invitation && 'url' in invitation ? invitation.url : null
  function announce(info: Invitation) {
    invitation = info
    table.io.emit('invitation', info)
  }
  table.io.on('connection', socket => {
    if (invitation) socket.emit('invitation', invitation)
  })
  let cleanup: (() => void) | undefined
  async function stop() {
    if (lifetime.signal.aborted) return
    lifetime.abort()
    publicUrl = null
    cleanup?.()
    await table.close()
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, stop)
  try {
    cleanup = attachRooms(table.io, { inviteBase, dbPath: join(data, 'results.sqlite') })
    console.log('\n  杰哥扑克  ·  虚拟筹码好友局\n')
    console.log('  本机打开  ' + table.address)
    console.log('  散局后按 Ctrl+C 关闭服务。游戏期间请保持电脑联网、不要休眠。\n')
    if (open && process.platform === 'win32') {
      // Fixed local URL. Never pass invitation URLs or credentials to the shell.
      spawn('rundll32.exe', ['url.dll,FileProtocolHandler', table.address], {
        windowsHide: true, stdio: 'ignore',
      }).on('error', () => console.warn('请在浏览器中打开上方本机地址。')).unref()
    }
    if (online) {
      const { signal } = lifetime
      const cpolarCfg = tunnelPref === 'cloudflare' ? null : await resolveCpolarConfig(data)
      if (tunnelPref === 'cpolar' && !cpolarCfg) {
        throw new Error('未检测到 cpolar 令牌。请先双击「配置国内加速.bat」填入免费的 cpolar Authtoken。')
      }
      const useCpolar = Boolean(cpolarCfg)
      const route = new AbortController()
      const onLost = () => {
        route.abort()
        publicUrl = null
        announce({ status: 'unavailable' })
        console.error('  隧道已断开。当前牌局保留在本机，原外网邀请已失效。')
      }
      let address: string
      if (useCpolar && cpolarCfg) {
        console.log(`  可先在本机开房。正在连接 cpolar 国内加速通道（节点：${cpolarCfg.region}）…`)
        const binary = await prepareCpolar(data, signal)
        address = await connectCpolar(binary, table.address, cpolarCfg.configPath, cpolarCfg.region, signal, onLost)
      } else {
        console.log('  可先在本机开房。正在连接并验证 Cloudflare 网址，可能需要两分钟…')
        console.log('  提示：如需国内低延迟直连，可双击「配置国内加速.bat」启用免费 cpolar 国内节点。')
        const binary = await prepareBinary(data, signal)
        address = await connectTunnel(binary, table.address, signal, onLost)
      }
      publicUrl = address
      const checking = AbortSignal.any([signal, route.signal])
      const reached = await checkRoute(address, table.instance, checking, useCpolar ? 12 : 36).catch(error => {
        if (!checking.aborted) throw error
        return false
      })
      if (checking.aborted) return
      let fallback = false
      const temporary = () => {
        if (fallback || checking.aborted) return
        fallback = true
        announce({ status: reached ? 'ready' : 'unverified', url: address, fixed: false })
        if (!reached) console.warn('  本机未能验证外网连接，建议先用手机移动网络试连。')
        console.log((useCpolar ? '  国内直连大厅  ' : reached ? '  本次临时大厅  ' : '  待验证临时网址  ') + address)
      }
      const fixed = await connectLobby(data, address, table.instance, checking, () => {
        console.warn('  固定大厅尚未连通，先使用当前公网直连网址。')
        temporary()
      }).catch(() => {
        if (!checking.aborted) console.warn('  固定大厅更新失败，已使用当前直连网址。')
        return null
      })
      if (checking.aborted) return
      if (fixed) {
        announce({ status: 'ready', url: fixed, fixed: true, directUrl: useCpolar ? address : undefined })
        if (useCpolar) console.log('  国内直连网址  ' + address)
        console.log('  固定联机大厅  ' + fixed + '/')
      } else temporary()
      console.log('  在本机开房后点「邀请」，把房间链接和口令分别发给好友。')
    }
  } catch (error) {
    if (lifetime.signal.aborted) return
    if (cleanup && online) {
      announce({ status: 'unavailable' })
      console.error('  外网启动失败，本机牌桌仍可用。', error instanceof Error ? error.message : '')
      return
    }
    await stop()
    throw error
  }
}

main().catch(err => {
  console.error(err.code === 'EADDRINUSE'
    ? `端口 ${port} 已被占用。请检查是否已启动杰哥扑克，或指定其他 PORT。`
    : '启动失败，' + (err.cause?.message ?? err.message))
  process.exitCode = 1
})
