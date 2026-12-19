import { execFileSync } from 'node:child_process'
import { readFile, rename, writeFile, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import QRCode from 'qrcode'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = join(root, '.local')
const name = 'jiege-poker'
const cli = join(root, 'gateway', 'node_modules', 'wrangler', 'bin', 'wrangler.js')
const env = { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' }
function wrangler(args, json = false) {
  const out = execFileSync(process.execPath, [cli, ...args], {
    cwd: join(root, 'pages'), env, encoding: 'utf8',
    stdio: json ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  })
  if (json) return JSON.parse(out)
}
function project() {
  return wrangler(['pages', 'project', 'list', '--json'], true)
    .find(p => p['Project Name'] === name)
}
async function verify(url) {
  const probe = (path, method = 'GET') => fetch(url + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(10000),
    headers: { 'User-Agent': 'JiegePoker-Pages-Setup/1.0' },
  })
  for (let attempt = 0; attempt < 35; attempt++) {
    try {
      const blocked = await probe('/_lobby', 'PUT')
      const result = await probe('/?room=001234')
      if (blocked.status === 403) {
        if (result.status === 302 && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/\?room=001234$/.test(result.headers.get('location'))) return true
        if (result.status === 503 && (await result.text()).includes('杰哥扑克 · 等待开桌')) return false
      }
    } catch { /* A new pages.dev certificate and DNS records may take a while. */ }
    if (attempt < 34) await delay(5000)
  }
  throw new Error('Pages 暂未通过验证，请稍后重新运行。原入口保持不变。')
}

async function setup() {
  await access(join(dir, 'worker-key.json'))
  let user
  try {
    user = wrangler(['whoami', '--json'], true)
  } catch { /* A new local installation may have no login. */ }
  const previousId = user?.accounts?.length === 1 ? user.accounts[0].id : undefined
  if (!user?.loggedIn || !user.tokenPermissions?.includes('pages:write')) {
    console.log('请在浏览器中使用原 Cloudflare 账号，在两分钟内完成授权。')
    wrangler(['login', '--scopes', 'account:read', 'user:read', 'workers_scripts:write', 'workers:write', 'pages:write'])
    user = wrangler(['whoami', '--json'], true)
  }
  const accountId = previousId || env.CLOUDFLARE_ACCOUNT_ID ||
    (user.accounts?.length === 1 ? user.accounts[0].id : undefined)
  if (!accountId || !user.accounts?.some(account => account.id === accountId)) {
    throw new Error('无法确认原 Worker 所在的 Cloudflare 账号，未发布。请使用原账号重试。')
  }
  env.CLOUDFLARE_ACCOUNT_ID = accountId
  const marker = join(dir, 'pages-created.txt')
  const owner = accountId + '/' + name
  const saved = (await readFile(marker, 'utf8').catch(() => '')).trim()
  if (saved && saved !== owner) throw new Error('Cloudflare 账号与上次部署不同，已停止。')
  const existing = project()
  if (existing) {
    if (saved !== owner || existing['Git Provider'] === 'Yes') {
      throw new Error('账号上已有同名 Pages 项目，已停止以避免覆盖。')
    }
  } else {
    // Request a pages.dev project explicitly. Wrangler can otherwise route
    // first-time creation to Workers, whose public domain is unreachable here.
    wrangler(['pages', 'project', 'create', name, '--production-branch', 'main', '--force'])
    await writeFile(marker, owner)
  }
  wrangler(['pages', 'deploy', 'public', '--project-name', name, '--branch', 'main', '--commit-dirty=true'])
  const domain = project()?.['Project Domains'].split(', ').find(host => /^jiege-poker(-[a-z0-9]+)?\.pages\.dev$/.test(host))
  if (!domain) throw new Error('未能确认 Pages 的正式域名，未切换入口。')
  const url = 'https://' + domain
  console.log('正在检查正式域名、房号和更新权限，首次使用可能需要几分钟。')
  const online = await verify(url)
  const png = await QRCode.toBuffer(url + '/', {
    width: 860, margin: 4, errorCorrectionLevel: 'Q', color: { dark: '#062e29', light: '#ffffff' },
  })
  await writeFile(join(dir, 'pages-domain.txt'), domain)
  await writeFile(join(root, '杰哥扑克-固定大厅.png'), png)
  const lobby = join(dir, 'lobby.txt')
  await writeFile(lobby + '.new', url + '\n')
  await rename(lobby + '.new', lobby)
  console.log('固定大厅已切换到 ' + url + '/')
  console.log(online ? '当前牌局保持在线。' : '当前显示等待开桌页，启动联机后即可使用。')
  console.log('项目目录里的「杰哥扑克-固定大厅.png」已更新。')
}

setup().catch(err => {
  console.error(err.status != null ? 'Cloudflare 命令未完成。请检查上方提示后重试。' : err.message)
  process.exitCode = 1
})
