import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

// Published by Cloudflare at https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2
const version = '2026.12.2'
const digest = '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
const url = `https://github.com/cloudflare/cloudflared/releases/download/${version}/cloudflared-windows-amd64.exe`

function verify(data: Uint8Array) {
  if (createHash('sha256').update(data).digest('hex') !== digest) {
    throw new Error('cloudflared 文件校验失败，已阻止运行。请核对下载来源。')
  }
}

export async function prepareBinary(dir: string, signal?: AbortSignal) {
  if (process.platform !== 'win32' || process.arch !== 'x64') return 'cloudflared'
  const file = join(dir, `cloudflared-${version}.exe`)
  if (existsSync(file)) {
    verify(await readFile(file))
    return file
  }
  console.log('首次运行，正在下载并校验 Cloudflare 隧道工具（约 56 MB）…')
  await mkdir(dir, { recursive: true })
  const timeout = AbortSignal.timeout(150_000)
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (!res.ok) throw new Error(`下载 cloudflared 失败（HTTP ${res.status}）`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  verify(bytes)
  const tmp = file + '.' + process.pid + '.part'
  try {
    await writeFile(tmp, bytes, { flag: 'wx' })
    await rename(tmp, file)
  } finally {
    await unlink(tmp).catch(() => {})
  }
  return file
}

export function quickUrl(line: string): string | undefined {
  return line.match(/https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com(?=[\s/|]|$)/i)?.[0]
}

// The tunnel must never outlive this app or forward to a later occupant of the port.
export function connectTunnel(binary: string, address: string, signal: AbortSignal, onLost: () => void) {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted()
    const child: ChildProcess = spawn(binary, [
      'tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', address,
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let base = ''
    let connected = false
    let closed = false
    let problem = ''
    const stop = () => { if (!closed) child.kill() }
    const timeout = setTimeout(() => {
      reject(new Error(problem || '连接 Cloudflare 超时，请检查网络后重试。'))
      stop()
    }, 60_000)
    process.once('exit', stop)
    signal.addEventListener('abort', stop, { once: true })
    function close(error?: Error) {
      if (closed) return
      closed = true
      clearTimeout(timeout)
      process.off('exit', stop)
      signal.removeEventListener('abort', stop)
      if (!connected) reject(error || new Error(problem || 'Cloudflare 隧道未能建立。'))
      else if (!signal.aborted) onLost()
    }
    child.once('error', close)
    child.once('close', () => close())
    for (const stream of [child.stdout!, child.stderr!]) {
      createInterface({ input: stream }).on('line', line => {
        base ||= quickUrl(line) || ''
        if (/ERR |error|failed/i.test(line)) {
          problem = line.replace(/https?:\/\/\S+/g, '[网址]').slice(0, 220)
        }
        if (!connected && base && /Registered tunnel connection/i.test(line)) {
          connected = true
          clearTimeout(timeout)
          resolve(base)
        }
      })
    }
  })
}

// The connector may register well before HTTPS can reach the edge. Keep the
// same URL during propagation and verify that it reaches this exact server.
export async function checkRoute(base: string, instance: string, signal: AbortSignal, attempts = 36) {
  const until = Date.now() + 150_000
  for (let i = 0; i < attempts && Date.now() < until; i++) {
    signal.throwIfAborted()
    try {
      const res = await fetch(base + '/healthz', {
        redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
      })
      if (res.ok && (await res.json() as { instance: string }).instance === instance) return true
    } catch { /* A new tunnel can take time to become reachable. */ }
    if (i + 1 < attempts) await delay(Math.min(5000, 1000 + i * 750), undefined, { signal })
  }
  return false
}
