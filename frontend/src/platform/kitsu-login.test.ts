// Kitsu's login alone (#4200): how many passwords go there, and a renewal that two syncs ask for at once.
import { join } from 'node:path'
import { ACCESS_REVOKED } from '@filmes/engine'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { KitsuSite } from '../../../packages/engine/test/sources/kitsu-site.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { Kitsu } from './kitsu'
import { openAuthDatabase } from './server-env'

const ORIGIN = 'https://finder.example'
const DAY = 24 * 3_600_000

afterEach(() => vi.restoreAllMocks())

/** The two images of a deploy over one auth.sqlite, on a day of its own: the
 * tries are counted by the process. */
function useLogin(start: number) {
  const databasePath = join(tempFolder('kitsu-login'), 'auth.sqlite')
  const site = new KitsuSite()
  const clock = { now: start }
  {
    using db = openAuthDatabase(databasePath)
    db.prepare(
      'INSERT INTO web_sessions (token_hash, email, expires_at) VALUES (?, ?, ?)',
    ).run('login', 'vera@example.org', start + 90 * DAY)
  }
  const image = () =>
    new Kitsu({
      origin: ORIGIN,
      clientId: '',
      tokenKey: Buffer.alloc(32, 42),
      databasePath,
      fetch: site.fetch,
      now: () => clock.now,
    })
  const one = image()
  const tries = async (person: string, senha: string) => {
    const answer = await one.handle(
      new Request(`${ORIGIN}/kitsu/conectar`, {
        method: 'POST',
        headers: { Origin: ORIGIN },
        body: new URLSearchParams({
          consentir: 'sim',
          usuario: KitsuSite.login,
          senha,
        }),
      }),
      { person, email: `${person}@example.org`, sessionHash: 'login' },
    )
    return new URL(answer.headers.get('Location')!, ORIGIN).searchParams.get(
      'erro',
    )
  }
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  return { site, clock, one, other: image(), tries }
}

const MINUTE = 60_000

test('one Pessoa has five tries in fifteen minutes, sent all at once too', async () => {
  const { site, clock, tries } = useLogin(Date.UTC(2026, 10, 1))
  const said = await Promise.all(
    Array.from({ length: 7 }, () => tries('ana', 'wrong')),
  )
  expect(said.filter((one) => one === 'tentativas')).toHaveLength(2)
  expect(site.logins).toHaveLength(5)
  // Hers alone, and it ends.
  expect(await tries('bia', 'right')).toBeNull()
  clock.now += 14 * MINUTE
  expect(await tries('ana', 'right')).toBe('tentativas')
  clock.now += 2 * MINUTE
  expect(await tries('ana', 'right')).toBeNull()
})

test('and everybody has ten a minute, below what Kitsu takes from one server', async () => {
  const { site, clock, tries } = useLogin(Date.UTC(2026, 10, 2))
  for (let n = 0; n < 10; n++)
    expect(await tries(`person-${n}`, 'wrong')).toBe('senha')
  expect(await tries('someone', 'right')).toBe('fila')
  expect(site.logins).toHaveLength(10)
  clock.now += MINUTE + 1
  expect(await tries('someone', 'right')).toBeNull()
  // Kitsu's own limit says the same to her.
  site.loginAnswers.push(new Response('Retry later', { status: 429 }))
  expect(await tries('other', 'right')).toBe('fila')
})

const VERA = { person: 'vera', email: 'vera@example.org' }

test('two syncs that meet at the end of a token renew it once', async () => {
  const { site, clock, one, other, tries } = useLogin(Date.UTC(2026, 10, 3))
  expect(await tries('vera', 'right')).toBeNull()
  clock.now += 30 * DAY
  const { signal } = new AbortController()
  const both = await Promise.allSettled([
    one.accessToken(VERA, signal),
    other.accessToken(VERA, signal),
  ])
  // The refresh token serves once: the other waits for its next turn.
  expect(both.map(({ status }) => status).toSorted()).toEqual([
    'fulfilled',
    'rejected',
  ])
  expect(site.logins.map(({ body }) => body['grant_type'])).toEqual([
    'password',
    'refresh_token',
  ])
  expect(site.token).toBe('kitsu_at_2')
  for (const image of [one, other])
    expect(await image.accessToken(VERA, signal)).toBe('kitsu_at_2')
})

test('a renewal with no answer keeps the connection, and a refused one ends it', async () => {
  const { site, clock, one, tries } = useLogin(Date.UTC(2026, 10, 4))
  expect(await tries('vera', 'right')).toBeNull()
  clock.now += 30 * DAY
  const { signal } = new AbortController()
  site.loginAnswers.push(new Response('down', { status: 503 }))
  await expect(one.accessToken(VERA, signal)).rejects.toThrow(
    'Kitsu OAuth exchange failed',
  )
  expect(one.connected(VERA)).toBe(true)
  site.refresh = 'spent elsewhere'
  expect(await one.accessToken(VERA, signal)).toBe(ACCESS_REVOKED)
  expect(one.connected(VERA)).toBe(false)
})
