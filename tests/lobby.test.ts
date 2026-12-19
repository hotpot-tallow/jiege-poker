import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { connectLobby, loadLobby } from '../app/lobby.js'

const pages = 'https://jiege-poker.pages.dev'
const legacy = 'https://jiege-poker.jiege-poker.workers.dev'
const target = 'https://table-one.trycloudflare.com'
const temp: string[] = []
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'jiege-lobby-'))
  temp.push(dir)
  await writeFile(join(dir, 'pages-domain.txt'), 'jiege-poker.pages.dev')
  await writeFile(join(dir, 'worker-key.json'), JSON.stringify({ UPDATE_KEY: 'x'.repeat(43) }))
  return dir
}
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const dir of temp.splice(0)) await rm(dir, { recursive: true })
})

it('sends the key only to the configured production entry, never to previews or lookalikes', async () => {
  const dir = await fixture()
  expect(await loadLobby(dir)).toBeNull()
  for (const url of [legacy, pages]) {
    await writeFile(join(dir, 'lobby.txt'), url)
    expect((await loadLobby(dir))?.url).toBe(url)
  }
  for (const url of [pages + '.example.org', pages + '/redirect', 'https://other.pages.dev',
    'https://test.jiege-poker.pages.dev', 'https://jiege-poker.other.workers.dev']) {
    await writeFile(join(dir, 'lobby.txt'), url)
    await expect(loadLobby(dir)).rejects.toThrow('固定大厅地址格式有误')
  }
})

it('publishes and verifies the invitation via Pages without a browser hop through workers.dev', async () => {
  const dir = await fixture()
  await writeFile(join(dir, 'lobby.txt'), pages)
  const send = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.redirect(target + '/?room=001234', 302))
  vi.stubGlobal('fetch', send)
  const fallback = vi.fn()
  expect(await connectLobby(dir, target, 'test', new AbortController().signal, fallback)).toBe(pages)
  expect(send.mock.calls.map(call => call[0])).toEqual([pages + '/_lobby', pages + '/?room=001234'])
  expect(send.mock.calls[0][1]).toMatchObject({ method: 'PUT', redirect: 'manual' })
  expect(send.mock.calls[1][1].headers).not.toHaveProperty('Authorization')
  expect(fallback).not.toHaveBeenCalled()
})
