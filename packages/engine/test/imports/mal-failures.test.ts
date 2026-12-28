import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { NARUTO, useAnime } from '../anime-shows.ts'
import type { MalSite } from '../sources/mal-site.ts'
import {
  failureLines,
  FILM,
  malScene,
  naruto,
  row,
  SHOW,
  SPIRITED,
} from './mal-scene.ts'

const DAY = 86_400_000
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
})
afterEach(() => void vi.useRealTimers())

const eps = (last: number, first = 1) =>
  Array.from({ length: last - first + 1 }, (_, n) => naruto(first + n))
const refusal = (status: number, headers: Record<string, string> = {}) =>
  new Response('<html>Request blocked</html>', { status, headers })
/** Teo saw a sixth episode of a show his file has five of. It has the film as
 * one he means to watch. */
const oneToSend = async (anime: ReturnType<typeof useAnime>) => {
  const s = await malScene(anime)
  const site: MalSite = s.site
  site.put(SHOW, 'watching', 5, 8)
  await s.file(row(SHOW, 'watching', 5, 8), row(FILM, 'plan_to_watch'))
  await s.mark(NARUTO, eps(6, 6))
  return s
}
const SIXTH = '20 status=watching&num_watched_episodes=6'

test('a write whose answer is lost goes again, with the same values', async () => {
  const s = await oneToSend(useAnime())
  s.site.troubles.push('lost')
  await s.sync()
  expect(s.sent()).toEqual([SIXTH, SIXTH])
  expect(s.there(SHOW)).toBe('watching 6 8')
  await s.sync()
  expect(s.sent()).toEqual([])
})

test('one nobody answered in this sync goes in the next, and an undo knows it', async () => {
  const s = await oneToSend(useAnime())
  s.site.troubles.push('lost', 'offline', 'offline')
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 6 8')
  expect((await s.login.connection.lastSync!('teo'))?.failure).toBe(
    'ECONNRESET',
  )
  expect((await s.summary()).undo).toMatchObject({ changes: 1, checks: false })
  s.sent()
  await s.sync()
  expect(s.sent()).toEqual([SIXTH])
  await s.sync()
  expect(s.sent()).toEqual([])
})

test.each([
  ['a server error', 500, 3],
  ['a block of our server', 403, 1],
  ['too many requests', 429, 1],
])('%s loses nothing and stops there', async (_name, status, asks) => {
  const s = await oneToSend(useAnime())
  await s.see(SPIRITED)
  for (let i = 0; i < asks; i++)
    s.site.troubles.push(refusal(status, { 'Retry-After': '120' }))
  await s.sync()
  expect(s.sent()).toEqual([])
  expect(s.site.troubles).toEqual([])
  const record = await s.login.connection.lastSync!('teo')
  expect(record?.waitUntil ?? null).toBe(
    status === 500 ? null : Date.now() + (status === 429 ? 120 : 3600) * 1000,
  )
  await s.sync()
  // Only a server that is back answers before its time.
  expect(s.sent()).toHaveLength(status === 500 ? 2 : 0)
  vi.setSystemTime(Date.now() + 3_600_001)
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 6 8')
  expect(s.there(FILM)).toBe('completed 1 0')
})

test('an expired access is renewed once, and a refused one keeps what waits', async () => {
  const s = await oneToSend(useAnime())
  const { connection } = s.login
  const token = connection.accessToken.bind(connection)
  let renewals = 0
  Object.assign(connection, {
    accessToken: async (person: string, _signal: unknown, refused?: string) => {
      const is = await token(person, new AbortController().signal)
      if (refused === undefined) return is
      renewals++
      s.site.tokens = new Set(['renewed-of-teo'])
      return 'renewed-of-teo'
    },
  })
  s.site.tokens = new Set()
  await s.sync()
  expect(renewals).toBe(1)
  expect(s.sent()).toEqual([SIXTH])

  Object.assign(connection, { accessToken: token })
  await s.mark(NARUTO, eps(7, 7))
  s.login.revoke('teo')
  await s.sync()
  expect(s.sent()).toEqual([])
  s.site.tokens = new Set(['fake-token-of-teo'])
  s.login.connect('teo')
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 7 8')
})

test('two syncs at once write each thing once', async () => {
  const s = await oneToSend(useAnime())
  await Promise.all([s.sync(), s.sync(), s.sync()])
  expect(s.sent()).toEqual([SIXTH])
})

test('a title it takes no entry of is set aside, until another file', async () => {
  const s = await oneToSend(useAnime())
  await s.see(SPIRITED)
  s.site.unknown.add(FILM)
  await s.sync()
  expect(s.sent()).toEqual([SIXTH])
  s.site.unknown.clear()
  await s.sync()
  expect(s.sent()).toEqual([])
  await s.file(row(SHOW, 'watching', 6, 8), row(FILM, 'plan_to_watch'))
  await s.sync()
  expect(s.there(FILM)).toBe('completed 1 0')
})

test('she disconnects while it sends: nothing more goes, and nothing is kept', async () => {
  const s = await oneToSend(useAnime())
  await s.see(SPIRITED)
  let asked = 0
  s.site.onRequest = async () => {
    if (++asked === 1) await s.disconnect()
  }
  await s.sync()
  expect(s.sent()).toHaveLength(1)
  expect(s.record()).toBeNull()
})

test('a failure is logged by its kind alone', async () => {
  const s = await oneToSend(useAnime())
  const lines = failureLines()
  s.site.troubles.push(refusal(403))
  await s.sync()
  vi.setSystemTime(Date.now() + DAY)
  s.site.unknown.add(SHOW)
  await s.sync()
  const text = lines()
  expect(text).toContain('HTTP 403')
  expect(text).toContain('1 title(s) refused')
  for (const secret of [
    'teo',
    'blocked<',
    'fake-token',
    NARUTO,
    'invalid_content',
  ])
    expect(text).not.toContain(secret)
})
