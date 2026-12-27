import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  afterEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import {
  browseCatalog,
  facetPage,
  filmDetails,
  makeEngine,
  nameBiography,
  namePage,
} from '../src/index.ts'
import { recordFailure } from './sources/support.ts'
import { NILO, NINE, useCredits, type Tmdb } from './tmdb-support.ts'

// The pages of TMDB's numbers are open to anyone, so an address can make the
// server ask TMDB (#3808): how many questions, how much of one request, and
// how long what TMDB had nothing for is kept.

const PER_MINUTE = 20
const LATER = {
  error: {
    code: 'rate_limited',
    message: expect.stringContaining('tente de novo em um minuto'),
  },
}
const UNKNOWN = { error: { code: 'unknown_target' } }

const answer = ({ vars }: Tmdb, key: string, body: object) =>
  writeFileSync(
    join(vars.FILMES_GRAVACOES, 'tmdb', `${key}.json`),
    JSON.stringify(body),
  )

/** A process that stays up, as the app's. */
const server = ({ fixture, vars }: Tmdb) => {
  const engine = makeEngine({ ...fixture.vars, ...vars })
  onTestFinished(() => engine.dispose())
  return engine
}

const person = (id: number) => namePage({ id: `tmdb-person-${id}` })
const studio = (id: number) =>
  facetPage({ kind: 'studio', id: `tmdb-company-${id}` })

afterEach(() => vi.useRealTimers())

describe('questions about whom no title credits', () => {
  test('stop at a few a minute, over people and studios, and never for someone a title credits', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-11-20T12:00:00Z'),
    })
    const engine = server(await useCredits())
    const ask = async (effect: ReturnType<typeof person>) =>
      (await engine.run(effect)).output

    for (let i = 0; i < PER_MINUTE; i++)
      expect(await ask(person(7000 + i))).toMatchObject(UNKNOWN)

    expect(await ask(person(7100))).toMatchObject(LATER)
    expect((await engine.run(studio(7100))).output).toMatchObject(LATER)
    expect(
      (
        await engine.run(
          browseCatalog({ include: { studios: ['tmdb-company-7101'] } }),
        )
      ).output,
    ).toMatchObject(LATER)
    // Asked before: the answer is kept, and it is no question.
    expect(await ask(person(7000))).toMatchObject(UNKNOWN)
    // Credited, with nothing asked of TMDB yet.
    expect(await ask(namePage({ id: NILO }))).toMatchObject({ id: NILO })
    expect(
      (await engine.run(facetPage({ kind: 'studio', id: NINE }))).output,
    ).toMatchObject({ id: NINE, total: 2 })

    vi.setSystemTime(new Date('2026-11-20T12:01:01Z'))
    expect(await ask(person(7100))).toMatchObject(UNKNOWN)
  })

  test('one request names only so many studios of TMDB', async () => {
    const tmdb = await useCredits()
    const ids = Array.from({ length: 21 }, (_, i) => `tmdb-company-${8000 + i}`)

    const outcome = await tmdb.run(
      browseCatalog({
        include: { studios: ids.slice(0, 11) },
        exclude: { studios: ids.slice(11) },
      }),
    )

    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

describe('what TMDB had nothing for', () => {
  const LATER_DAY = { FILMES_HOJE: '2026-11-22' }
  const inCatalog = {
    cast: [{ media_type: 'movie', id: 64006, title: 'x' }],
    crew: [],
  }
  const after = (tmdb: Tmdb, effect: ReturnType<typeof person>) =>
    tmdb.fixture.run(effect, { ...tmdb.vars, ...LATER_DAY })

  /** The show the Catálogo has, as TMDB credits it. */
  const VILA = {
    media_type: 'tv',
    id: 90701,
    name: 'Vila Serena',
    first_air_date: '2019-01-01',
    character: 'Bia',
  }

  test.each([
    ['nobody of that number', undefined],
    [
      'someone with no title in the Catálogo',
      {
        id: 7200,
        name: 'Ana Sol',
        combined_credits: { ...inCatalog, cast: [] },
      },
    ],
  ])('is asked again days later: %s', async (_, first) => {
    const tmdb = await useCredits()
    answer(tmdb, 'externos-tv-90701', { imdb_id: 'tt9050701' })
    if (first) answer(tmdb, 'pessoa-7200-pt-BR', first)
    expect((await tmdb.run(person(7200))).output).toMatchObject(UNKNOWN)

    answer(tmdb, 'pessoa-7200-pt-BR', {
      id: 7200,
      name: 'Ana Sol',
      combined_credits: { cast: [VILA], crew: [] },
    })

    expect((await after(tmdb, person(7200))).output).toMatchObject({
      name: 'Ana Sol',
    })
  })

  test('a studio with no title in the Catálogo is asked again days later', async () => {
    const tmdb = await useCredits()
    answer(tmdb, 'externos-tv-90701', { imdb_id: 'tt9050701' })
    answer(tmdb, 'estudio-7300', { id: 7300, name: 'Casa Sol' })
    expect((await tmdb.run(studio(7300))).output).toMatchObject(UNKNOWN)

    answer(tmdb, 'estudio-7300-tv', { results: [VILA] })

    expect(
      (await tmdb.fixture.run(studio(7300), { ...tmdb.vars, ...LATER_DAY }))
        .output,
    ).toMatchObject({ name: 'Casa Sol', total: 1 })
  })
})

test('the biography of someone with no title in the Catálogo is refused, as her page is', async () => {
  const tmdb = await useCredits()
  answer(tmdb, 'pessoa-7400-pt-BR', {
    id: 7400,
    name: 'Ana Sol',
    biography: 'Uma atriz.',
    combined_credits: { cast: [], crew: [] },
  })
  const id = 'tmdb-person-7400'

  expect((await tmdb.run(namePage({ id }))).output).toMatchObject(UNKNOWN)
  expect((await tmdb.run(nameBiography({ id }))).output).toMatchObject(UNKNOWN)
})

describe('an older answer the cache keeps', () => {
  test("a person's still gives her photo and biography when the new question fails", async () => {
    const tmdb = await useCredits()
    // As before #3819: with no `combined_credits`.
    answer(tmdb, 'pessoa-900-pt-BR', {
      id: 900,
      name: 'Nilo Faria',
      biography: 'Um diretor.',
      profile_path: '/nilo.jpg',
    })
    await tmdb.ok(namePage({ id: NILO }))
    recordFailure(tmdb.vars.FILMES_GRAVACOES, 'tmdb', 'pessoa-900-pt-BR', {
      motivo: 'HTTP 503',
    })

    expect(await tmdb.ok(namePage({ id: NILO }))).toMatchObject({
      person: {
        photo: expect.stringContaining('/nilo.jpg'),
        biography: { text: 'Um diretor.' },
      },
    })
  })

  test("a Série de TV's still gives its backdrop", async () => {
    const tmdb = await useCredits()
    // As before #3813: with no `aggregate_credits`.
    answer(tmdb, 'extras-tv-9501', {
      id: 9501,
      images: { backdrops: [{ iso_639_1: null, file_path: '/v.jpg' }] },
      credits: { cast: [], crew: [] },
    })
    const read = async () =>
      (await tmdb.ok(filmDetails({ films: ['tt9050701'] })))[0]?.backdrop
    const first = await read()
    expect(first).toContain('/v.jpg')
    recordFailure(tmdb.vars.FILMES_GRAVACOES, 'tmdb', 'extras-tv-9501', {
      motivo: 'HTTP 503',
    })

    expect(await read()).toBe(first)
  })
})
