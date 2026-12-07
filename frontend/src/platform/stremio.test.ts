// The Stremio add-on on the server (#698): the manifest, the catalogs and
// the `subtitles` request that marks a film as opened, by the token in the
// path; and the Pessoa's ficha that connects, disconnects and answers the
// next-day question. The real engine over the fixture.
import { makeEngine, stremioConnect, type Vars } from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { RECORDED } from '../../../packages/engine/test/sources/support'
import {
  stremioAddon,
  stremioFormAction,
  stremioPanel,
  stremioPreflight,
} from './stremio'

const ORIGIN = 'http://localhost'
const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}
const MILAGRES = 'tt9000601'
const TOMORROW = { FILMES_HOJE: '2026-11-21' }

const post = (path: string, fields: [string, string][], origin = ORIGIN) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    body,
    headers: { origin },
  })
}

async function withEngine<A>(
  fixture: Fixture,
  task: (engine: ReturnType<typeof makeEngine>) => Promise<A>,
  vars: Vars = {},
) {
  const engine = makeEngine({ ...fixture.vars, ...RECORDED, ...vars })
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

const tokenFor = async (fixture: Fixture, person: string) =>
  (await fixture.ok(stremioConnect({ person }))).token

const body = async (response: Response) =>
  (await response.json()) as Record<string, unknown>

// the add-on:
it('answers her manifest with her catalogs and no stream', async () => {
  const fixture = useFixture()
  const token = await tokenFor(fixture, 'teo')

  const response = await withEngine(fixture, (engine) =>
    stremioAddon(engine, token, 'manifest.json'),
  )

  expect(response.status).toBe(200)
  expect(response.headers.get('access-control-allow-origin')).toBe('*')
  const manifest = await body(response)
  const catalogs = manifest.catalogs as Array<Record<string, unknown>>
  expect(catalogs.at(0)).toEqual({
    type: 'movie',
    id: 'recommended',
    name: 'Recomendados pra você',
  })
  expect(catalogs.at(1)).toEqual({
    type: 'movie',
    id: 'session',
    name: 'Sessão de hoje',
  })
  // Her Prateleiras by Clima, named by the Clima.
  expect(catalogs.find((c) => c.id === 'mood-1')).toEqual({
    type: 'movie',
    id: 'mood-1',
    name: expect.stringMatching(/^\p{Lu}/u),
  })
  expect(catalogs.at(-1)).toEqual({
    type: 'movie',
    id: 'watchlist',
    name: 'Minha lista',
  })
  expect(JSON.stringify(manifest.resources)).not.toContain('stream')
})

it('answers a catalog as Stremio metas, with the extra or without', async () => {
  const fixture = useFixture()
  const token = await tokenFor(fixture, 'teo')

  const [plain, extra] = await withEngine(fixture, async (engine) => [
    await body(
      await stremioAddon(engine, token, 'catalog/movie/recommended.json'),
    ),
    await body(
      await stremioAddon(
        engine,
        token,
        'catalog/movie/recommended/skip=0.json',
      ),
    ),
  ])

  const metas = plain.metas as Array<Record<string, unknown>>
  expect(metas.length).toBeGreaterThan(0)
  expect(metas.find((m) => m.id === MILAGRES)).toEqual({
    id: MILAGRES,
    type: 'movie',
    name: 'Pequenos Milagres',
    poster: expect.stringContaining('image.tmdb.org'),
    releaseInfo: expect.stringMatching(/^\d{4}$/),
  })
  expect(extra).toEqual(plain)
})

it('answers a Clima catalog by its place', async () => {
  const fixture = useFixture()
  const token = await tokenFor(fixture, 'teo')

  const response = await withEngine(fixture, (engine) =>
    stremioAddon(engine, token, 'catalog/movie/mood-1.json'),
  )

  expect(response.status).toBe(200)
  expect(((await body(response)).metas as unknown[]).length).toBeGreaterThan(0)
})

it('a subtitles request marks the film, which is a question the next day', async () => {
  const fixture = useFixture()
  const token = await tokenFor(fixture, 'teo')

  const response = await withEngine(fixture, (engine) =>
    stremioAddon(
      engine,
      token,
      `subtitles/movie/${MILAGRES}/videoHash=abc&videoSize=123.json`,
    ),
  )
  const panel = await withEngine(
    fixture,
    (engine) => stremioPanel(engine, 'teo', 'bruno'),
    TOMORROW,
  )

  expect(await body(response)).toEqual({ subtitles: [] })
  expect(panel?.questions).toEqual({
    today: '2026-11-21',
    list: [expect.objectContaining({ film: MILAGRES })],
  })
})

it('an unknown token, catalog or resource is 404', async () => {
  const fixture = useFixture()
  const token = await tokenFor(fixture, 'teo')

  const statuses = await withEngine(fixture, async (engine) =>
    Promise.all(
      [
        ['nope', 'manifest.json'],
        ['nope', 'catalog/movie/recommended.json'],
        ['nope', `subtitles/movie/${MILAGRES}.json`],
        [token, 'catalog/movie/other.json'],
        [token, 'catalog/movie/mood-9.json'],
        [token, `stream/movie/${MILAGRES}.json`],
      ].map(
        async ([t, rest]) => (await stremioAddon(engine, t!, rest!)).status,
      ),
    ),
  )

  expect(statuses).toEqual([404, 404, 404, 404, 404, 404])
  expect(stremioPreflight().status).toBe(204)
})

// her Stremio ficha:
it('connecting gives the link in the fragment only', async () => {
  const fixture = useFixture()

  const response = await withEngine(fixture, (engine) =>
    stremioFormAction(
      post('/pessoas/bruno/stremio', [['acao', 'conectar']]),
      'bruno',
      BRUNO,
      engine,
      ORIGIN,
    ),
  )
  const location = response.headers.get('location')!
  const panel = await withEngine(fixture, (engine) =>
    stremioPanel(engine, 'bruno', 'bruno'),
  )

  expect(response.status).toBe(303)
  expect(location).toMatch(
    /^\/meu-gosto\?stremio=conectado#stremio-link=[\w-]{43}$/,
  )
  expect(panel).toMatchObject({ connected: true, editable: true })
})

it('a Dono connects a Pessoa who is no Dono, never another Dono', async () => {
  const fixture = useFixture()

  const [teo, vera] = await withEngine(fixture, async (engine) => [
    await stremioFormAction(
      post('/pessoas/teo/stremio', [['acao', 'conectar']]),
      'teo',
      BRUNO,
      engine,
      ORIGIN,
    ),
    await stremioFormAction(
      post('/pessoas/vera/stremio', [['acao', 'conectar']]),
      'vera',
      BRUNO,
      engine,
      ORIGIN,
    ),
  ])
  const veraPanel = await withEngine(fixture, (engine) =>
    stremioPanel(engine, 'vera', 'bruno'),
  )

  expect(teo.headers.get('location')).toMatch(
    /^\/pessoas\/teo\?stremio=conectado#/,
  )
  expect(vera.headers.get('location')).toBe(
    '/pessoas/vera?stremio=outra-dona#stremio',
  )
  expect(veraPanel).toEqual({
    connected: false,
    since: null,
    editable: false,
    questions: { today: '', list: [] },
  })
})

it('disconnecting stops the link', async () => {
  const fixture = useFixture()
  const token = await tokenFor(fixture, 'bruno')

  const response = await withEngine(fixture, (engine) =>
    stremioFormAction(
      post('/pessoas/bruno/stremio', [['acao', 'desconectar']]),
      'bruno',
      BRUNO,
      engine,
      ORIGIN,
    ),
  )
  const manifest = await withEngine(fixture, (engine) =>
    stremioAddon(engine, token, 'manifest.json'),
  )

  expect(response.headers.get('location')).toBe(
    '/meu-gosto?stremio=desconectado#stremio',
  )
  expect(manifest.status).toBe(404)
})

it('a Nota from the home answers the question; "Não vi" from her page too', async () => {
  const fixture = useFixture()
  const token = await tokenFor(fixture, 'teo')
  await withEngine(fixture, async (engine) => {
    await stremioAddon(engine, token, `subtitles/movie/${MILAGRES}.json`)
    await stremioAddon(engine, token, 'subtitles/movie/tt9000602.json')
  })

  const [rated, notSeen, again] = await withEngine(
    fixture,
    async (engine) => [
      await stremioFormAction(
        post('/pessoas/teo/stremio', [
          ['acao', 'responder'],
          ['filme', MILAGRES],
          ['nota', '8'],
          ['voltar', 'inicio'],
        ]),
        'teo',
        BRUNO,
        engine,
        ORIGIN,
      ),
      await stremioFormAction(
        post('/pessoas/teo/stremio', [
          ['acao', 'responder'],
          ['filme', 'tt9000602'],
          ['nao-vi', 'sim'],
        ]),
        'teo',
        BRUNO,
        engine,
        ORIGIN,
      ),
      await stremioFormAction(
        post('/pessoas/teo/stremio', [
          ['acao', 'responder'],
          ['filme', MILAGRES],
          ['nota', '8'],
        ]),
        'teo',
        BRUNO,
        engine,
        ORIGIN,
      ),
    ],
    TOMORROW,
  )

  expect(rated.headers.get('location')).toBe('/?stremio=respondido#stremio')
  expect(notSeen.headers.get('location')).toBe(
    '/pessoas/teo?stremio=nao-viu#stremio',
  )
  expect(again.headers.get('location')).toBe(
    '/pessoas/teo?stremio=sem-pergunta#stremio',
  )
})

it('refuses a bad form, another site, no login and an unknown Pessoa', async () => {
  const fixture = useFixture()

  const statuses = await withEngine(fixture, async (engine) => [
    (
      await stremioFormAction(
        post('/pessoas/teo/stremio', [
          ['acao', 'responder'],
          ['filme', MILAGRES],
          ['nota', '11'],
        ]),
        'teo',
        BRUNO,
        engine,
        ORIGIN,
      )
    ).status,
    (
      await stremioFormAction(
        post(
          '/pessoas/teo/stremio',
          [['acao', 'conectar']],
          'https://evil.example',
        ),
        'teo',
        BRUNO,
        engine,
        ORIGIN,
      )
    ).status,
    (
      await stremioFormAction(
        post('/pessoas/teo/stremio', [['acao', 'conectar']]),
        'teo',
        null,
        engine,
        ORIGIN,
      )
    ).status,
    (
      await stremioFormAction(
        post('/pessoas/ninguem/stremio', [['acao', 'conectar']]),
        'ninguem',
        BRUNO,
        engine,
        ORIGIN,
      )
    ).status,
  ])

  expect(statuses).toEqual([400, 403, 303, 404])
})
