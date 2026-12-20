import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'

const downloadUrl = 'https://www.cpolar.com/static/downloads/cpolar-stable-windows-amd64.zip'
const validToken = /^[A-Za-z0-9+/=_-]{16,256}$/
const validRegions = new Set(['cn_top', 'cn', 'cn_vip', 'hk', 'us', 'eu', 'au'])

export const cpolarOriginPattern = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.){1,4}cpolar\.(?:top|cn|io)$/i

export function cpolarUrl(line: string): string | undefined {
  const match = line.match(
    /https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.){1,4}cpolar\.(?:top|cn|io)(?=[\s"'/|]|$)/i,
  )
  return match?.[0].toLowerCase()
}

export function normalizeRegion(region?: string): string {
  const value = (region ?? '').trim().toLowerCase()
  return validRegions.has(value) ? value : 'cn_top'
}

export interface CpolarConfig {
  configPath: string
  region: string
}

function parseYamlConfig(text: string): { token?: string; region?: string } {
  const token = text.match(/^\s*authtoken\s*:\s*["']?([^\s"'#]+)["']?/m)?.[1]
  const region = text.match(/^\s*region\s*:\s*["']?([^\s"'#]+)["']?/m)?.[1]
  return { token, region }
}

export async function saveCpolarConfig(dir: string, rawToken: string, region = 'cn_top'): Promise<CpolarConfig> {
  const token = rawToken.trim()
  if (!validToken.test(token)) {
    throw new Error('cpolar Authtoken 格式无效，请从 dashboard.cpolar.com/auth 复制完整令牌。')
  }
  const normalizedRegion = normalizeRegion(region)
  const folder = join(dir, 'cpolar')
  await mkdir(folder, { recursive: true })
  const configPath = join(folder, 'cpolar.yml')
  const content = `authtoken: ${token}\nregion: ${normalizedRegion}\n`
  await writeFile(configPath, content, { encoding: 'utf8', mode: 0o600 })
  return { configPath, region: normalizedRegion }
}

export async function resolveCpolarConfig(dir: string): Promise<CpolarConfig | null> {
  const envRegion = process.env.CPOLAR_REGION
  const envToken = process.env.CPOLAR_AUTHTOKEN?.trim()
  if (envToken) {
    return saveCpolarConfig(dir, envToken, normalizeRegion(envRegion))
  }
  const candidates = [
    join(dir, 'cpolar', 'cpolar.yml'),
    join(homedir(), '.cpolar', 'cpolar.yml'),
  ]
  for (const configPath of candidates) {
    if (!existsSync(configPath)) continue
    try {
      const parsed = parseYamlConfig(await readFile(configPath, 'utf8'))
      if (parsed.token && validToken.test(parsed.token)) {
        return {
          configPath,
          region: normalizeRegion(envRegion || parsed.region),
        }
      }
    } catch { /* Ignore unreadable candidate config and check next. */ }
  }
  return null
}

function extractZipWindows(zipPath: string, destDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      'Expand-Archive -LiteralPath $env:JIEGE_ZIP -DestinationPath $env:JIEGE_DEST -Force',
    ], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, JIEGE_ZIP: zipPath, JIEGE_DEST: destDir },
    })
    let stderr = ''
    child.stderr?.on('data', chunk => { stderr += String(chunk) })
    child.once('error', reject)
    child.once('close', code => {
      if (code === 0) resolve()
      else reject(new Error(stderr.trim() || `解压 cpolar 失败（退出码 ${code}）`))
    })
  })
}

export async function prepareCpolar(dir: string, signal?: AbortSignal): Promise<string> {
  if (process.platform !== 'win32' || process.arch !== 'x64') return 'cpolar'
  const folder = join(dir, 'cpolar')
  const localBin = join(folder, 'cpolar.exe')
  if (existsSync(localBin)) return localBin
  for (const installed of ['C:\\Program Files\\cpolar\\cpolar.exe', 'C:\\cpolar\\cpolar.exe']) {
    if (existsSync(installed)) return installed
  }
  console.log('首次使用国内通道，正在下载 cpolar 客户端（约 8 MB）…')
  await mkdir(folder, { recursive: true })
  const timeout = AbortSignal.timeout(120_000)
  const res = await fetch(downloadUrl, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (!res.ok) throw new Error(`下载 cpolar 失败（HTTP ${res.status}）`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  const zipPath = join(folder, `cpolar-${process.pid}.zip`)
  try {
    await writeFile(zipPath, bytes)
    await extractZipWindows(zipPath, folder)
  } finally {
    await rm(zipPath, { force: true }).catch(() => {})
  }
  if (!existsSync(localBin)) throw new Error('未在安装包中找到 cpolar.exe。')
  return localBin
}

export function connectCpolar(
  binary: string,
  address: string,
  configPath: string,
  region: string,
  signal: AbortSignal,
  onLost: () => void,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted()
    const target = new URL(address)
    const hostPort = `${target.hostname}:${target.port || '80'}`
    const child: ChildProcess = spawn(binary, [
      'http',
      '-config', configPath,
      '-region', normalizeRegion(region),
      '-log', 'stdout',
      '-log-level', 'INFO',
      '-inspect-addr', 'false',
      '-redirect-https', 'true',
      hostPort,
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })

    let connected = false
    let closed = false
    let problem = ''
    const stop = () => { if (!closed) child.kill() }
    const timeout = setTimeout(() => {
      reject(new Error(problem || '连接 cpolar 国内节点超时，请检查网络或 Authtoken 后重试。'))
      stop()
    }, 45_000)
    process.once('exit', stop)
    signal.addEventListener('abort', stop, { once: true })

    function close(error?: Error) {
      if (closed) return
      closed = true
      clearTimeout(timeout)
      process.off('exit', stop)
      signal.removeEventListener('abort', stop)
      if (!connected) reject(error || new Error(problem || 'cpolar 隧道未能建立。'))
      else if (!signal.aborted) onLost()
    }

    child.once('error', close)
    child.once('close', () => close())

    for (const stream of [child.stdout!, child.stderr!]) {
      createInterface({ input: stream }).on('line', line => {
        if (/authToken auth failed|authentication failed/i.test(line)) {
          problem = 'cpolar 令牌认证失败，请运行「配置国内加速.bat」重新填入正确的 Authtoken。'
          stop()
          return
        }
        if (/real.?name|实名/i.test(line)) {
          problem = 'cpolar 国内节点需要先在官网完成免费实名认证（dashboard.cpolar.com）。'
          stop()
          return
        }
        if (/failed|error|level=error/i.test(line)) {
          problem = line.replace(/https?:\/\/\S+/g, '[网址]').slice(0, 220)
        }
        const found = cpolarUrl(line)
        if (!connected && found) {
          connected = true
          clearTimeout(timeout)
          resolve(found)
        }
      })
    }
  })
}
