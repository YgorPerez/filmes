// MyAnimeList's login on the server (#4199): the way there and back, the first file, the sends, a renewal lost or refused, and all
// that takes the access away. Its double keeps any request that is not OAuth or a write to her list. No request reaches the network.
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'

// The sqlite store, as in production: only it deletes a Conta.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { NARUTO, useAnime } from '../../../packages/engine/test/anime-shows.ts'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ORIGIN = 'https://finder.example'
const SPIRITED = 'tt0245429'
const FILM = 199
const HERE = '/servicos?servico=myanimelist'
const MAL = {
  FILMES_MAL_CLIENT_ID: 'mal-app',
  FILMES_MAL_CLIENT_SECRET: 'mal-app-word',
  FILMES_MAL_ON: 'on',
}

const scene = async (anime: ReturnType<typeof useAnime>) => {
  // The app has one engine for its process: each test takes an app of its own.
  vi.resetModules()
  const { answerSends, importAnimeFile, personRate, personSeen } =
    await import('@filmes/engine')
  const { appOver } = await import('../../test/service-app')
  const { appEngine, syncServicesOf } = await import('./engine')
  const { runAccountDeletion } = await import('./push')
  const { withRequestScope } = await import('./server-env')
  anime.add(NARUTO, [220])
  anime.add(SPIRITED)
  await anime.update()
  const app = await appOver(anime.fixture, { ...anime.vars, ...MAL })
  const run = async (
    effect: Parameters<ReturnType<typeof appEngine>['run']>[0],
  ) => {
    expect((await appEngine().run(effect)).exitCode).toBe(0)
  }
  onTestFinished(async () => {
    expect(app.mal.forbidden).toEqual([])
    expect(app.mal.bodiesRead).toBe(0)
    await appEngine().dispose()
  })
  return {
    ...app,
    fixture: anime.fixture,
    /** Her word on all that waits, past the page. */
    answerAll: () =>
      appEngine().run(answerSends({ person: 'vera', create: true })),
    /** Her file, with Naruto's third episode and what else she has. */
    file: (more = '') =>
      run(
        importAnimeFile({
          person: 'vera',
          content: Buffer.from(
            '<myanimelist><anime><series_animedb_id>20</series_animedb_id><my_status>Watching</my_status><my_watched_episodes>3</my_watched_episodes><my_score>0</my_score></anime>' +
              more +
              '</myanimelist>',
          ),
        }),
      ),
    see: () =>
      run(
        personSeen({ person: 'vera', film: SPIRITED, watched: '2026-11-19' }),
      ),
    rate: (rating: number) =>
      run(
        personRate({ person: 'vera', ratings: [{ film: SPIRITED, rating }] }),
      ),
    sync: () => syncServicesOf({ person: 'vera', asked: true }),
    auth: () => {
      const db = new DatabaseSync(process.env['AUTH_DATABASE_PATH']!)
      onTestFinished(() => db.close())
      return db
    },
    deleteAccount: async () => {
      const owner = (await withRequestScope(app.signed))!
      await withRequestScope(async () => {
        await app.signed()
        return runAccountDeletion(
          new Request(ORIGIN, {
            method: 'POST',
            headers: { Cookie: app.cookie, Origin: ORIGIN },
          }),
          owner,
          'vera',
        )
      })
    },
    mine: () =>
      anime.fixture.docs
        .list('connected-services')
        .filter((path) => path.includes('myanimelist')),
  }
}

test('she connects, brings her file, and what changes here goes there', async () => {
  const app = await scene(useAnime())
  const { mal, post, send, view, connectMal, fixture } = app
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(await view('myanimelist')).toMatchObject({
    connected: false,
    way: 'write',
    sends: null,
  })
  expect(await post('/myanimelist/conectar')).toBe(`${HERE}&erro=consentimento`)
  // A way back that nobody asked for.
  expect(await send('/myanimelist/retorno?code=stolen&state=made-up')).toBe(
    `${HERE}&erro=servico`,
  )
  expect(mal.asks).toEqual([])

  const { consent, back, landed } = await connectMal()
  expect(landed).toBe(HERE)
  expect(consent.origin + consent.pathname).toBe(
    'https://myanimelist.net/v1/oauth2/authorize',
  )
  expect(Object.fromEntries(consent.searchParams)).toEqual({
    client_id: 'mal-app',
    redirect_uri: `${ORIGIN}/myanimelist/retorno`,
    response_type: 'code',
    state: expect.stringMatching(/^[\w-]{43}$/),
    code_challenge: expect.stringMatching(/^[\w-]{43}$/),
    code_challenge_method: 'plain',
  })
  expect(mal.asks).toEqual([
    {
      grant_type: 'authorization_code',
      code: 'fake-mal-code',
      client_id: 'mal-app',
      client_secret: 'mal-app-word',
      redirect_uri: `${ORIGIN}/myanimelist/retorno`,
      // `plain`: the verifier is the challenge.
      code_verifier: consent.searchParams.get('code_challenge'),
    },
  ])
  // The same way back again.
  expect(await send(back)).toBe(`${HERE}&erro=servico`)
  expect(mal.asks).toHaveLength(1)

  // Nothing goes before her file.
  await app.see()
  await app.sync()
  expect(mal.sent).toEqual([])
  expect(await view('myanimelist')).toMatchObject({
    connected: true,
    syncedAt: null,
    sends: { needsFile: true, asks: [] },
  })
  await app.file()
  await app.sync()
  // Her file lacks the film: one yes of hers creates it, and it goes at once.
  expect(mal.sent).toEqual([])
  expect(await view('myanimelist')).toMatchObject({
    sends: { needsFile: false, asks: [{ id: FILM }] },
  })
  expect(
    await post('/servicos/criar', {
      servico: 'myanimelist',
      resposta: 'criar',
      titulos: String(FILM),
    }),
  ).toBe(`${HERE}&feito=respondido`)
  expect(mal.sent).toEqual([`${FILM} status=completed&num_watched_episodes=1`])
  expect(await view('myanimelist')).toMatchObject({
    syncedAt: expect.any(Number),
    sends: { needsFile: false, left: 0, asks: [] },
    undo: { changes: 1 },
  })

  // The tokens are kept sealed, and are in no document of hers.
  const auth = app.auth()
  const { tokens } = auth.prepare('SELECT tokens FROM service_grants').get()!
  const kept = [
    Buffer.from(tokens as Uint8Array).toString(),
    JSON.stringify(auth.prepare('SELECT * FROM service_grants').all()),
    ...fixture.docs.list('').map((path) => fixture.docs.read(path)),
    ...warned.mock.calls.flat().map(String),
  ].join('\n')
  expect(kept).not.toMatch(/fake-mal/)

  // Disconnecting asks nothing of it, which has no such question; what was sent stays there.
  expect(await post('/myanimelist/desconectar')).toBe(HERE)
  expect(mal.asks).toHaveLength(1)
  expect(mal.list.get(FILM)).toBeDefined()
  // Her own file stays, with nothing of what was sent.
  expect(app.mine()).toEqual(['connected-services/vera/myanimelist.json'])
  expect(await view('myanimelist')).toMatchObject({
    connected: false,
    remains: false,
    sends: null,
  })
})

test('it is there only with both keys and FILMES_MAL_ON=on', async () => {
  const { view, post } = await scene(useAnime())
  for (const [name, value] of [
    ['FILMES_MAL_ON', ''],
    ['FILMES_MAL_ON', 'true'],
    ['FILMES_MAL_CLIENT_ID', ''],
    ['FILMES_MAL_CLIENT_SECRET', ''],
    ['FILMES_CONNECTIONS_OFF', 'myanimelist'],
  ] as const) {
    const before = process.env[name]
    vi.stubEnv(name, value)
    // Her file still comes in.
    expect(await view('myanimelist')).toMatchObject({
      way: 'file',
      connected: false,
    })
    expect(await post('/myanimelist/conectar', { consentir: 'sim' })).toBeNull()
    vi.stubEnv(name, before)
  }
  expect(await view('myanimelist')).toMatchObject({ way: 'write' })
})

test('a renewal whose answer is lost is asked again; a refused one ends the access and loses nothing', async () => {
  const app = await scene(useAnime())
  const { mal, view, connectMal } = app
  const logged = (['warn', 'error', 'info'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  )
  await connectMal()
  await app.file(
    `<anime><series_animedb_id>${FILM}</series_animedb_id><my_status>Plan to Watch</my_status></anime>`,
  )
  await app.see()
  const auth = app.auth()
  const again = () => auth.exec('UPDATE service_syncs SET tried_at = 0')
  auth.exec('UPDATE service_grants SET expires_at = 1')
  mal.answers.push('lost')
  await app.sync()
  expect(mal.sent).toEqual([])
  again()
  await app.sync()
  // The old refresh token goes again: it still works there.
  expect(mal.asks.slice(1).map((ask) => ask['refresh_token'])).toEqual([
    'fake-mal-refresh-1',
    'fake-mal-refresh-1',
  ])
  expect(mal.sent).toHaveLength(1)

  await app.rate(8)
  auth.exec('UPDATE service_grants SET expires_at = 1')
  mal.answers.push(Response.json({ error: 'invalid_request' }, { status: 401 }))
  again()
  await app.sync()
  expect(mal.sent).toHaveLength(1)
  expect(await view('myanimelist')).toMatchObject({
    connected: false,
    remains: true,
  })
  await connectMal()
  await app.sync()
  expect(mal.sent.slice(1)).toEqual([`${FILM} score=8`])
  expect(logged.flatMap(({ mock }) => mock.calls.flat()).join()).not.toMatch(
    /fake-mal|Spirited|tt0245429/,
  )
})

test('she says which titles to create, and deleting the Conta leaves nothing', async () => {
  const app = await scene(useAnime())
  const { mal, post, view, connectMal } = app
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await connectMal()
  await app.file()
  await app.see()
  await app.sync()
  expect(mal.sent).toEqual([])
  expect(await view('myanimelist')).toMatchObject({
    sends: { asks: [{ id: FILM, year: expect.any(Number) }] },
  })
  const create = (body: Record<string, string>) =>
    post('/servicos/criar', { servico: 'myanimelist', ...body })
  const wrong: Record<string, string>[] = [
    { resposta: 'talvez', titulos: String(FILM) },
    { resposta: 'criar', titulos: 'x' },
    { resposta: 'criar' },
  ]
  for (const body of wrong) expect(await create(body)).toMatch(/erro=falha$/)
  // A child's profile answers nothing, and its page says why.
  const file = 'people/vera.md'
  const adult = app.fixture.docs.read(file)
  app.fixture.docs.write(
    file,
    adult.replace('---\n', '---\nbirth_year: 2016\n'),
  )
  expect(await create({ resposta: 'criar', titulos: String(FILM) })).toBe(
    '/servicos',
  )
  expect(await app.answerAll()).toMatchObject({
    output: { status: 'child', answered: 0 },
  })
  app.fixture.docs.write(file, adult)
  expect(await create({ resposta: 'criar', titulos: String(FILM) })).toBe(
    `${HERE}&feito=respondido`,
  )
  // The other tab still shows the question.
  expect(await create({ resposta: 'deixar', titulos: String(FILM) })).toBe(
    `${HERE}&erro=mudou`,
  )
  expect(mal.sent).toEqual([`${FILM} status=completed&num_watched_episodes=1`])

  await app.deleteAccount()
  const auth = app.auth()
  for (const table of ['service_grants', 'service_syncs', 'service_attempts'])
    expect(auth.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
  expect(app.mine()).toEqual([])
})
