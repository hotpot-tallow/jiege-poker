import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

interface Lobby {
  url: string
  key: string
}

// This configuration stays outside dist. Only the public URL is shared.
export async function loadLobby(dir: string): Promise<Lobby | null> {
  let url: string
  try {
    url = (await readFile(join(dir, 'lobby.txt'), 'utf8')).trim()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  // Send the update key only to the two deployments controlled by this project.
  if (url !== 'https://jiege-poker.jiege-poker.workers.dev') {
    // Cloudflare may append a unique suffix if the project name is taken.
    const domain = (await readFile(join(dir, 'pages-domain.txt'), 'utf8').catch(() => '')).trim()
    if (!/^jiege-poker(-[a-z0-9]+)?\.pages\.dev$/.test(domain) || url !== 'https://' + domain) {
      throw new Error('固定大厅地址格式有误。')
    }
  }
  const { UPDATE_KEY: key } = JSON.parse(await readFile(join(dir, 'worker-key.json'), 'utf8'))
  if (typeof key !== 'string' || !/^[\w-]{43}$/.test(key)) throw new Error('固定大厅配置有误。')
  return { url, key }
}

// Reject redirects during registration so the key never follows a redirect.
// A successful PUT alone is insufficient: check the exact public invite too.
export async function publishLobby(lobby: Lobby, origin: string, instance: string, signal: AbortSignal) {
  const headers = { 'User-Agent': 'JiegePoker-Launcher/1.0' }
  const options = () => ({
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), redirect: 'manual' as const,
  })
  const response = await fetch(lobby.url + '/_lobby', {
    ...options(), method: 'PUT',
    headers: {
      ...headers, Authorization: 'Bearer ' + lobby.key,
      'X-Game-Origin': origin, 'X-Game-Instance': instance,
    },
  })
  if (response.status !== 204) throw new Error('大厅更新失败 HTTP ' + response.status)
  const path = '/?room=001234'
  const check = await fetch(lobby.url + path, { ...options(), headers })
  if (check.status !== 302 || check.headers.get('location') !== origin + path) {
    throw new Error('大厅跳转未通过验证。')
  }
}

export async function connectLobby(
  dir: string, origin: string, instance: string, signal: AbortSignal,
  onFallback: () => void,
): Promise<string | null> {
  const lobby = await loadLobby(dir)
  if (!lobby) return null
  for (let i = 0; ; i++) {
    signal.throwIfAborted()
    try {
      await publishLobby(lobby, origin, instance, signal)
      return lobby.url
    } catch (error) {
      signal.throwIfAborted()
      if (i === 0) onFallback()
      if (i >= 8) throw error
      await delay(Math.min(30000, 3000 * 2 ** i), undefined, { signal })
    }
  }
}
