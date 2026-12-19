import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { attachRooms } from '../server/index.js'
import { listen, project } from './http.js'
import { prepareBinary, connectTunnel, checkRoute } from './cloudflared.js'

const online = process.argv.includes('--online')
const open = process.argv.includes('--open')
const port = Number(process.env.PORT ?? 3000)
const data = join(project, '.local')

async function main() {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 端口无效。')
  await mkdir(data, { recursive: true })
  const lifetime = new AbortController()
  let publicUrl: string | null = null
  const base = () => publicUrl
  const table = await listen(port, base)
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
    cleanup = attachRooms(table.io, { inviteBase: base, dbPath: join(data, 'results.sqlite') })
    console.log('\n  杰哥扑克  ·  虚拟筹码好友局\n')
    console.log('  本机打开  ' + table.address)
    console.log('  散局后按 Ctrl+C 关闭服务。游戏期间请保持电脑联网、不要休眠。\n')
    if (online) {
      const { signal } = lifetime
      console.log('  正在建立临时联机通道…')
      const binary = await prepareBinary(data, signal)
      const address = await connectTunnel(binary, table.address, signal, () => {
        publicUrl = null
        console.error('  隧道已断开。当前牌局保留在本机，原外网邀请已失效。')
      })
      publicUrl = address
      const reached = await checkRoute(address, table.instance, signal)
      if (signal.aborted) return
      if (!publicUrl) throw new Error('临时通道已断开，请重新启动。')
      if (!reached) throw new Error('本机未能通过公网地址验证牌桌。请检查 DNS 和网络，或使用本机试玩入口。')
      console.log('  联机大厅  ' + address)
      console.log('  在本机开房后点「邀请」，把房间链接和口令分别发给好友。')
    }
    if (open && !lifetime.signal.aborted && process.platform === 'win32') {
      // Fixed local URL. Never pass invitation URLs or credentials to the shell.
      spawn('rundll32.exe', ['url.dll,FileProtocolHandler', table.address], {
        windowsHide: true, stdio: 'ignore',
      }).on('error', () => console.warn('请在浏览器中打开上方本机地址。')).unref()
    }
  } catch (error) {
    if (lifetime.signal.aborted) return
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
