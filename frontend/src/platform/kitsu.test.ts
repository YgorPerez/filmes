// Kitsu on the server (#4200): the password that is traded once and is nowhere after, the first sync, an access Kitsu ended with
// something still to send, and the ways out, over the app's own engine and Kitsu in memory (`kitsu-site.ts`). No request
// reaches the network.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'

// The sqlite store, as in production: only it deletes a Conta.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { markEpisodes } from '@filmes/engine'
import {
  episodeId,
  NARUTO,
  useAnime,
} from '../../../packages/engine/test/anime-shows.ts'
import { mappedScene } from '../../../packages/engine/test/imports/anime-scene.ts'
import { KitsuSite } from '../../../packages/engine/test/sources/kitsu-site.ts'
import { appOver, ORIGIN } from '../../test/service-app'
import { appEngine, syncServicesOf } from './engine'
import { runAccountDeletion } from './push'
import { withRequestScope } from './server-env'
import { receiveServerFailures } from './server-failures'

afterEach(() => {
  receiveServerFailures(undefined)
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const MARKER = 'Marca4200Secreta'
const PASSWORD = `${MARKER} é&=+%`
/** It, as a form, base64 or a hash would carry it. */
const TRACES = [
  MARKER,
  ...[0, 1, 2].map((at) =>
    Buffer.from(MARKER.slice(at, at + 12)).toString('base64'),
  ),
  Buffer.from(MARKER).toString('hex'),
]
const page = (erro?: string) =>
  `/servicos?servico=kitsu${erro ? `&erro=${erro}` : ''}`

test('she connects Kitsu with a password that stays nowhere, and leaves it', async () => {
  const anime = useAnime()
  await mappedScene(anime, false)
  const { fixture } = anime
  const app = await appOver(fixture, {
    ...anime.vars,
    FILMES_REPORTS_DB: join(fixture.root, 'reports.sqlite'),
    FILMES_FAILURE_REPORTS: 'on',
  })
  const { kitsu, connectKitsu, post, view, answers, signed, cookie } = app
  const said: unknown[] = []
  for (const way of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, way).mockImplementation((...words) => {
      said.push(way, ...words)
    })
  receiveServerFailures(async (error) => void said.push('report', error))
  /** Everything she or anybody could read of it later. */
  const everywhere = async () => {
    const texts = [
      ...answers,
      JSON.stringify(await app.page()),
      ...said.map((one) =>
        one instanceof Error
          ? `${one.message} ${one.stack} ${String(one.cause)}`
          : JSON.stringify(one),
      ),
      ...readdirSync(fixture.root, { recursive: true, withFileTypes: true })
        .filter((one) => one.isFile())
        .map((one) =>
          readFileSync(join(one.parentPath, one.name)).toString('latin1'),
        ),
    ].join('\n')
    return [...TRACES, KitsuSite.login, kitsu.token, kitsu.refresh].filter(
      (one) => texts.includes(one),
    )
  }
  kitsu
    .knows({ id: 11, title: 'Naruto', episodes: 4, ageRating: 'PG' })
    .put(11, { progress: 1, ratingTwenty: 15 })

  expect(await view('kitsu')).toMatchObject({ connected: false, titles: 0 })
  // With no yes, or no password, nothing goes there.
  expect(
    await post('/kitsu/conectar', {
      usuario: KitsuSite.login,
      senha: PASSWORD,
    }),
  ).toBe(page('consentimento'))
  expect(await post('/kitsu/conectar', { consentir: 'sim' })).toBe(
    page('dados'),
  )
  expect(kitsu.logins).toEqual([])

  // Wrong, then Kitsu down in each way, one of them quoting what it was sent.
  expect(await connectKitsu(PASSWORD)).toBe(page('senha'))
  kitsu.loginAnswers.push(
    new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }),
    new Response(`no such thing: ${PASSWORD}`, { status: 200 }),
  )
  expect(await connectKitsu(PASSWORD)).toBe(page('indisponivel'))
  expect(await connectKitsu(PASSWORD)).toBe(page('indisponivel'))
  expect(said).toEqual([
    'warn',
    'Kitsu OAuth password failed: HTTP 400 invalid_grant',
    'warn',
    'Kitsu connection failed: ECONNREFUSED',
    'warn',
    'Kitsu connection failed: the answer is not JSON',
  ])
  expect(await view('kitsu')).toMatchObject({ connected: false })

  kitsu.password = PASSWORD
  expect(await connectKitsu(PASSWORD)).toBe(page())
  expect(kitsu.logins).toHaveLength(4)
  expect(kitsu.logins.at(-1)).toEqual({
    path: 'token',
    body: {
      grant_type: 'password',
      username: KitsuSite.login,
      password: PASSWORD,
    },
  })
  // The first sync ran as she came back.
  await vi.waitFor(async () =>
    expect(await view('kitsu')).toMatchObject({
      connected: true,
      titles: 1,
      syncing: false,
      failed: false,
      endsAt: null,
    }),
  )
  expect(await everywhere()).toEqual([])

  // Kitsu ends her access with an episode still to send.
  const mark = (number: number) =>
    appEngine().run(
      markEpisodes({
        person: 'vera',
        show: NARUTO,
        episodes: [episodeId(NARUTO, 1, number)],
        source: 'Finder',
      }),
    )
  kitsu.token = 'kitsu_at_other'
  kitsu.refresh = 'kitsu_rt_other'
  expect((await mark(2)).exitCode).toBe(0)
  await syncServicesOf({ person: 'vera', asked: true })
  expect(await view('kitsu')).toMatchObject({ connected: false, remains: true })
  expect(kitsu.of(11)).toMatchObject({ progress: 1 })
  // She connects again later, and it goes.
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout'], shouldAdvanceTime: true })
  onTestFinished(() => void vi.useRealTimers())
  vi.setSystemTime(Date.now() + 60_000)
  expect(await connectKitsu(PASSWORD)).toBe(page())
  await syncServicesOf({ person: 'vera', asked: true })
  expect(kitsu.of(11)).toMatchObject({ progress: 2, ratingTwenty: 15 })

  // Disconnecting ends the access there too, and takes out what came from it.
  const access = kitsu.token
  expect(await post('/kitsu/desconectar')).toBe(page())
  expect(kitsu.logins.at(-1)).toEqual({
    path: 'revoke',
    body: { token: access },
  })
  expect(await view('kitsu')).toMatchObject({
    connected: false,
    remains: false,
    titles: 0,
  })
  expect(kitsu.of(11)).toMatchObject({ progress: 2 })
  expect(await everywhere()).toEqual([])

  // Off, it has no address and no place on the page.
  vi.stubEnv('FILMES_CONNECTIONS_OFF', 'kitsu')
  expect(await view('kitsu')).toBeUndefined()
  expect(await connectKitsu(PASSWORD)).toBeNull()
  vi.stubEnv('FILMES_CONNECTIONS_OFF', '')
  expect(await app.send('/kitsu/retorno?code=x&state=y')).toBe(405)

  // Too many tries, however right this one is, and Kitsu hears nothing.
  const asked = kitsu.logins.length
  expect(await connectKitsu(PASSWORD)).toBe(page('tentativas'))
  expect(kitsu.logins).toHaveLength(asked)

  // An hour later. Deleting the Conta ends it there and leaves nothing here.
  vi.setSystemTime(Date.now() + 3_600_000)
  expect(await connectKitsu(PASSWORD)).toBe(page())
  const last = kitsu.token
  const deleted = await withRequestScope(async () => {
    const owner = (await signed())!
    return runAccountDeletion(
      new Request(ORIGIN, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: ORIGIN },
      }),
      owner,
      'vera',
    )
  })
  expect(JSON.stringify(deleted.answer)).toContain('/entrar')
  expect(kitsu.logins.at(-1)).toEqual({ path: 'revoke', body: { token: last } })
  using auth = new DatabaseSync(process.env['AUTH_DATABASE_PATH']!)
  for (const table of ['service_grants', 'service_syncs', 'service_attempts'])
    expect(auth.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
  expect(fixture.docs.list('connected-services')).toEqual([])
  await appEngine().dispose()
}, 30_000)
