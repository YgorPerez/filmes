import { randomBytes } from 'node:crypto'
import {
  type Engine,
  type EngineServices,
  type Run,
  filmPage,
  markEpisodes,
  setShowState,
  tvPosition,
  watchlistAdd,
} from '@filmes/engine'
import type { ToWatchView } from '@filmes/finder/to-watch'
import type { Effect } from 'effect'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  direct,
  sources,
  pairedDevice,
  protectedPair,
  tvOrigin,
  tvPairingSetup,
  tvOwner,
} from '../../test/finder'
import { appUnfinishedFilms } from './film-page'
import * as engines from './engine'
import { personalRequest } from './finder-personal'
import { requestLimit } from './owners'
import { OWNER_REQUIRED } from '#/content/required'
import { readToWatch, readTracking, saveTracking } from '#/content/to-watch'

// What the compiler and the router do around a server function: check what the browser sent, then run it for whose profile is
// in use (`profileMiddleware`).
type Handler = (call: { context: object; data: unknown }) => unknown
vi.mock('@tanstack/react-start', async (original) => ({
  ...(await original<object>()),
  createServerFn: () => {
    let check = (value: unknown) => value
    const built = {
      middleware: () => built,
      validator: (next: typeof check) => {
        check = next
        return built
      },
      handler:
        (run: Handler) =>
        async ({ context, data }: { context: object; data?: unknown }) =>
          run({ context, data: check(data) }),
    }
    return built
  },
}))

/** The page as the site asks for it, signed in as `person`. */
const site = (person: string | null, data?: object) =>
  readToWatch({
    context: { owner: person === null ? null : { ...tvOwner, person } },
    data,
  } as never)

afterEach(() => void vi.restoreAllMocks())

const HORAS = 'tt9000104'
const JARDIM = 'tt9000301'

/** Bruno's list has one film and he stopped another; Iara's has a third. */
async function toWatchCasa(fixture: Fixture) {
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const ok = async <A, E>(effect: Effect.Effect<A, E, EngineServices | Run>) =>
    expect((await engine.run(effect)).exitCode).toBe(0)
  await ok(
    tvPosition(
      deviceToken,
      ['bruno'],
      JARDIM,
      3_600_000,
      [0],
      '',
      'bruno',
      7_200_000,
    ),
  )
  await ok(watchlistAdd({ person: 'bruno', film: HORAS }))
  await ok(watchlistAdd({ person: 'iara', film: 'tt9000105' }))
  const done = await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const { account } = done.output
  const device = (body: object, token = deviceToken) =>
    api('para-ver', token, body)
  return {
    engine,
    deviceToken,
    device,
    phone: (query = '', token?: string) =>
      phoneOf(engine, account, query, token),
  }
}

/** The phone of Bruno's Conta. */
const phoneOf = (
  engine: Engine,
  account: string,
  query: string,
  token = 'phone',
) =>
  personalRequest(
    new Request(`${tvOrigin}/api/pessoal/para-ver${query}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
    'para-ver',
    {
      verify: async (given) => {
        if (given !== 'phone') throw new Error('invalid token')
        return {
          token: given,
          clientId: 'phone',
          scopes: ['finder'],
          extra: { account, owner: tvOwner },
        }
      },
      engine,
      reads: requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
      cursorKey: randomBytes(32),
    },
  )

test('the site, the phone and the TV answer the same Para ver, of the Pessoa who asks', async () => {
  const { engine, device, phone } = await toWatchCasa(useFixture())
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const page = await site('bruno')

  expect(page).toMatchObject({ total: 2, next: null })
  expect(page?.films).toMatchObject([
    {
      id: JARDIM,
      title: 'Jardim Suspenso',
      progress: 0.5,
      started: true,
      household: 'casa-do-bruno',
      position: 3_600_000,
      lengthMs: 7_200_000,
    },
    {
      id: HORAS,
      title: 'As Horas Lentas',
      imdbRating: 7.4,
      watchlist: 'filmes',
    },
  ])
  expect(page?.films[1]).not.toHaveProperty('started')
  expect(await (await phone()).json()).toEqual(page)
  expect(await (await device({ person: 'bruno' })).json()).toEqual(page)
  await expect(site(null)).rejects.toThrow(OWNER_REQUIRED)
  const iara = (await (await device({ person: 'iara' })).json()) as ToWatchView
  expect(iara.films.map((film) => film.id)).toEqual(['tt9000105'])
})

test('the filters and the order go by the words of the address on each route', async () => {
  const { engine, device, phone } = await toWatchCasa(useFixture())
  const asked = {
    situacao: 'minha-lista',
    ordem: 'titulo',
    tipo: 'filme',
    'sem-tipo': 'anime',
  }
  const ids = async (response: Response) =>
    ((await response.json()) as ToWatchView).films.map((film) => film.id)
  expect(await ids(await device({ person: 'bruno', ...asked }))).toEqual([
    HORAS,
  ])
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  expect((await site('bruno', asked))?.films.map((f) => f.id)).toEqual([HORAS])
  const query = '?' + new URLSearchParams(asked)
  expect(await ids(await phone(query))).toEqual([HORAS])
  expect(await ids(await phone('?tipo=serie'))).toEqual([])
  expect(await ids(await phone('?situacao=comecados'))).toEqual([JARDIM])
})

test('a série she put aside has its own word, and every page says there is one', async () => {
  const { engine, device, phone } = await toWatchCasa(useFixture())
  const show = 'tt9050701'
  await engine.run(setShowState({ person: 'bruno', show, state: 'paused' }))
  const paused = (await (
    await phone('?situacao=pausadas')
  ).json()) as ToWatchView
  expect(paused.films).toMatchObject([
    { id: show, title: 'Vila Serena', state: 'paused' },
  ])
  const left = await device({ person: 'bruno', situacao: 'larguei' })
  expect(await left.json()).toMatchObject({ films: [], total: 0, aside: 1 })
  const all = (await (await phone()).json()) as ToWatchView
  expect(all.films.map((film) => film.id)).toEqual([JARDIM, HORAS])
})

test('a cursor of no page, a stranger and a profile behind its PIN are refused', async () => {
  const { device, phone } = await toWatchCasa(useFixture())
  expect((await phone('?cursor=x')).status).toBe(400)
  expect((await phone('', 'other')).status).toBe(401)
  expect((await device({ person: 'bruno', cursor: 'x' })).status).toBe(400)
  expect((await device({ person: 'vera' })).status).toBe(403)
  expect((await device({})).status).toBe(400)
  expect((await device({ person: 'bruno' }, 'other')).status).toBe(401)

  const casa = await protectedPair(useFixture())
  const read = (person: string) =>
    casa.api('para-ver', casa.partial, { person })
  expect((await read('bruno')).status).toBe(200)
  expect((await read('iara')).status).toBe(403)
})

test('signed-in Home and all Para ver routes use the same playable next episode', async () => {
  const { engine, deviceToken, device, phone } = await toWatchCasa(useFixture())
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const film = 'tt9050701'
  sources({ ...direct, film, season: 2, episode: 1 })
  const done = { episode: 'tt9050711', season: 1, number: 1, completed: true }
  const saved = await engine.run(
    tvPosition(deviceToken, ['bruno'], film, 0, [0], done),
  )
  expect(saved.exitCode).toBe(0)
  const card = expect.objectContaining({
    id: film,
    episode: expect.objectContaining({ code: 'T2E1' }),
  })
  expect(await appUnfinishedFilms('bruno')).toContainEqual(card)
  const asked = { situacao: 'comecados' }
  const page = await site('bruno', asked)
  expect(page?.films).toContainEqual(card)
  expect(await (await phone('?situacao=comecados')).json()).toEqual(page)
  expect(await (await device({ person: 'bruno', ...asked })).json()).toEqual(
    page,
  )
})

test('the site, phone and TV include manual progress without a playback source in the started filter', async () => {
  const { engine, device, phone } = await toWatchCasa(useFixture())
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const show = 'tt9050702'
  await engine.run(
    markEpisodes({ person: 'bruno', show, episodes: ['tt9050721'] }),
  )
  const asked = { situacao: 'comecados' }
  const page = await site('bruno', asked)
  expect(page?.films).toContainEqual(
    expect.objectContaining({
      id: show,
      started: true,
      position: 0,
      episode: expect.objectContaining({ episode: 'tt9050722', code: 'T1E2' }),
    }),
  )
  expect(await (await phone('?situacao=comecados')).json()).toEqual(page)
  expect(await (await device({ person: 'bruno', ...asked })).json()).toEqual(
    page,
  )
  expect(
    await (await device({ person: 'iara', ...asked })).json(),
  ).toMatchObject({ total: 0 })
})

test('episode choices and marks require the active profile', async () => {
  const { engine } = tvPairingSetup(useFixture())
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const data = {
    show: 'tt9050702',
    person: 'bruno',
    episode: 'tt9050722',
    through: false,
    requestId: 'one',
  }
  const call = (person: string | null) =>
    ({
      context: { owner: person === null ? null : { ...tvOwner, person } },
      data,
    }) as never
  await expect(readTracking(call(null))).rejects.toThrow(OWNER_REQUIRED)
  await expect(saveTracking(call(null))).rejects.toThrow(OWNER_REQUIRED)
  expect(await readTracking(call('iara'))).toEqual([])
  expect(await saveTracking(call('iara'))).toBe(false)
  expect(
    (await readTracking(call('bruno'))).map((choice) => choice.code),
  ).toEqual(['T1E1', 'T1E2', 'T1E3'])
})

test.each([
  { through: false, watched: ['tt9050722'] },
  { through: true, watched: ['tt9050721', 'tt9050722'] },
])(
  'retrying a mark preserves the selected episodes (through=$through)',
  async ({ through, watched }) => {
    const fixture = useFixture()
    const { engine } = tvPairingSetup(fixture)
    vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
    const show = 'tt9050702'
    const person = 'bruno'
    const save = () =>
      saveTracking({
        context: { owner: { ...tvOwner, person } },
        data: {
          show,
          person,
          episode: 'tt9050722',
          through,
          requestId: 'retry',
        },
      } as never)
    expect(await save()).toBe(true)
    expect(await save()).toBe(true)
    const page = await fixture.ok(filmPage({ id: show, viewer: person }))
    expect(page.viewer?.progress?.watched).toEqual(watched)
  },
)
