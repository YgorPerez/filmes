import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import {
  follow,
  listCreate,
  listDelete,
  listEdit,
  makeEngine,
  markEpisodes,
  peoplePhotos,
  personCreate,
  personRate,
  personStats,
  publicStatsEntries,
  publicStatsTitles,
  statsEntries,
  statsTitles,
  statsValues,
  type StatsListId,
  type StatsListOrder,
} from '../../src/index.ts'
import { signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import { watch } from '../social/watch.ts'

// The whole lists of the Estatísticas (#3194, spec #3166, D26): who and what appears most, her Notas against IMDb's and
// her progress. Read by hand from the fixture's CSVs: Helena Prado directed O Farol de Areia, Maré Baixa and Cidade de
// Vidro; Rui Tavares, Fronteira, of the Trilogia da Fronteira with Fronteira II.

const FAROL = 'tt9000101'
const MARE = 'tt9000102'
const VIDRO = 'tt9000103'
const FRONTEIRA = 'tt9000401'
const FRONTEIRA_II = 'tt9001903'
const VILA = 'tt9050701'
const HELENA = 'Q9000001'
const TRILOGIA = 'Q9001903'

const withOlga = async (fixture: Fixture) => {
  const { ok } = fixture
  await ok(personCreate({ name: 'Olga' }))
  await ok(watch('olga', { film: FAROL, watched: '2024-01-10', rating: 9 }))
  await ok(watch('olga', { film: FAROL, watched: '2024-03-05', rewatch: true }))
  await ok(watch('olga', { film: MARE, watched: '2024-02-11', rating: 4 }))
  await ok(watch('olga', { film: VIDRO, watched: null, rating: 8 }))
  await ok(
    watch('olga', { film: FRONTEIRA, watched: '2025-02-11', rating: 10 }),
  )
  for (const episode of ['tt9050711', 'tt9050712'])
    await ok(
      markEpisodes({
        person: 'olga',
        show: VILA,
        episodes: [episode],
        date: '2025-06-02',
      }),
    )
  await ok(personRate({ person: 'olga', ratings: [{ film: VILA, rating: 9 }] }))
  return fixture
}

const olga = { person: 'olga', period: 'all' } as const

const read = async (
  { ok }: Fixture,
  of: StatsListId,
  order: StatsListOrder = 'watched',
) => ok(statsEntries({ ...olga, of, order }))

const ids = (list: { readonly titles: ReadonlyArray<{ id: string }> }) =>
  list.titles.map(({ id }) => id)

describe('who and what appears most', () => {
  test('a director with her titles, her Notas and their mean', async () => {
    const fixture = await withOlga(useFixture())

    const list = await read(fixture, 'directors')
    const behind = await fixture.ok(
      statsTitles({ ...olga, of: `directors/${HELENA}` }),
    )

    expect(list.total).toBe(2)
    expect(list.entries[0]).toEqual({
      key: `directors/${HELENA}`,
      label: 'Helena Prado',
      titles: 3,
      rated: 3,
      mean: 7,
      progress: null,
    })
    // Her highest Nota first.
    expect(ids(behind)).toEqual([FAROL, VIDRO, MARE])
  })

  test('the highest Nota asks for three rated titles', async () => {
    const fixture = await withOlga(useFixture())

    const list = await read(fixture, 'directors', 'rated')

    // Rui Tavares has one film, with 10.
    expect(list.entries.map(({ label }) => label)).toEqual(['Helena Prado'])
    // The page says so from the same number.
    expect((await fixture.ok(statsValues(olga))).fewestRated).toBe(3)
  })

  test('films and Séries count together, and every list adds up', async () => {
    const fixture = await withOlga(useFixture())
    const { ok } = fixture
    const { lists } = await ok(statsValues(olga))

    expect(lists).toContain('creators')
    expect(lists).toContain('genres')
    for (const of of lists) {
      const list = await read(fixture, of)
      expect(list.entries).toHaveLength(list.total)
      for (const entry of list.entries) {
        const behind = await ok(statsTitles({ ...olga, of: entry.key }))
        expect([entry.key, behind.total]).toEqual([entry.key, entry.titles])
        expect(behind.titles).toHaveLength(entry.titles)
      }
    }
  })

  test('a page at a time, to the end', async () => {
    const fixture = await withOlga(useFixture())
    const page = (offset: number) =>
      fixture.ok(statsEntries({ ...olga, of: 'genres', offset, limit: 2 }))

    const whole = await read(fixture, 'genres')
    const first = await page(0)
    const second = await page(2)

    expect(whole.total).toBeGreaterThan(2)
    expect([...first.entries, ...second.entries]).toEqual(
      whole.entries.slice(0, 4),
    )
  })

  test('no such list is invalid usage', async () => {
    const { run } = await withOlga(useFixture())

    const outcome = await run(
      statsEntries({ ...olga, of: 'editors' as StatsListId }),
    )

    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

test('the decades, the ones between with nothing', async () => {
  const { ok } = await withOlga(useFixture())

  const { decades } = await ok(statsValues(olga))

  // Fronteira is of 2008; the others, of 2012 to 2019.
  expect(decades).toMatchObject([
    { key: 'decade:2000', titles: 1, rated: 1, mean: 10 },
    { key: 'decade:2010', titles: 4, rated: 4, mean: 7.5 },
  ])
})

test('her Nota against IMDb, by how far apart', async () => {
  const { ok } = await withOlga(useFixture())

  const { crowd } = await ok(statsValues(olga))
  const above = await ok(statsTitles({ ...olga, of: 'above' }))

  // Of what she rated, only Vila Serena has IMDb's: 8,4 for her 9.
  expect(crowd).toMatchObject({ count: 1, shareAbove: 1 })
  expect(crowd.mean).toBeCloseTo(0.6)
  expect(crowd.bars.map((bar) => bar.titles)).toEqual([
    0, 0, 0, 0, 0, 1, 0, 0, 0,
  ])
  expect(above.titles).toMatchObject([{ id: VILA, rating: 9, imdb: 8.4 }])
})

test('half a point apart goes to the bar of 1, on either side', async () => {
  const { ok } = useFixture()
  await ok(personCreate({ name: 'Olga' }))
  // Both have 6,5 on IMDb.
  const ratings = [
    { film: 'tt9003401', rating: 7 },
    { film: 'tt9006714', rating: 6 },
  ]
  for (const { film, rating } of ratings)
    await ok(watch('olga', { film, watched: '2024-01-10', rating }))

  const { crowd } = await ok(statsValues(olga))

  expect(crowd.bars.map((bar) => bar.titles)).toEqual([
    0, 0, 0, 1, 0, 1, 0, 0, 0,
  ])
})

test('what she saw most: films again, Séries by episodes', async () => {
  const { ok } = await withOlga(useFixture())

  const films = await ok(statsTitles({ ...olga, of: 'mostFilms' }))
  const shows = await ok(statsTitles({ ...olga, of: 'mostShows' }))

  expect(films.titles).toMatchObject([{ id: FAROL, times: 2 }])
  expect(shows.titles).toMatchObject([{ id: VILA, times: 2 }])
})

test('the years of the page are the same whatever it counts', async () => {
  const { ok } = await withOlga(useFixture())

  const films = await ok(statsValues({ ...olga, kind: 'films' }))
  const year = await ok(statsValues({ ...olga, period: { year: 2024 } }))

  expect(films.periods).toEqual([2024, 2025])
  expect(year.periods).toEqual([2024, 2025])
})

describe('the progress', () => {
  const listOf = (title: string, films: ReadonlyArray<string>) =>
    listCreate({
      title,
      visibility: 'public',
      items: films.map((film) => ({ film })),
    })

  test('a Série de filmes, with what she saw and what is left', async () => {
    const fixture = await withOlga(useFixture())
    const { ok } = fixture

    const { entries } = await read(fixture, 'series')
    const of = `series/${TRILOGIA}`
    const seen = await ok(statsTitles({ ...olga, of: `${of}/seen` }))
    const left = await ok(statsTitles({ ...olga, of: `${of}/left` }))

    expect(entries).toMatchObject([
      { key: of, titles: 1, progress: { kind: 'series', total: 2 } },
    ])
    expect(ids(seen)).toEqual([FRONTEIRA])
    expect(left.titles).toMatchObject([
      { id: FRONTEIRA_II, title: 'Fronteira II', day: null, times: 0 },
    ])
  })

  test('a Lista counts while who made it shows it', async () => {
    // One engine for every read, as the app's.
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    const ok: Fixture['ok'] = async (effect, _, as) => {
      const outcome = await engine.run(effect, as)
      if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
      return outcome.output
    }
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await ok(follow({ handle: 'beto' }), {}, ana.as)
    await ok(watch('ana', { film: FAROL }), {}, ana.as)
    const { id } = await ok(listOf('Quase', [FAROL, VIDRO]), {}, beto.as)
    const asked = { person: 'ana', period: 'all' } as const
    const read = async () => {
      const { entries } = await ok(
        statsEntries({ ...asked, of: 'filmLists' }),
        {},
        ana.as,
      )
      const left = await ok(
        statsTitles({ ...asked, of: `filmLists/${id}/left` }),
        {},
        ana.as,
      )
      const { progress } = await ok(personStats(asked), {}, ana.as)
      return [entries, left.titles, progress.filmLists].map((l) => l.length)
    }
    const show = (visibility: 'public' | 'private') =>
      ok(listEdit({ id, visibility }), {}, beto.as)

    expect(await read()).toEqual([1, 1, 1])
    await show('private')
    expect(await read()).toEqual([0, 0, 0])
    await show('public')
    expect(await read()).toEqual([1, 1, 1])
    await ok(listDelete({ id }), {}, beto.as)
    expect(await read()).toEqual([0, 0, 0])
  })

  test('the closest to done first, then the done, then the untouched', async () => {
    const fixture = useFixture()
    const { ok } = fixture
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await ok(follow({ handle: 'beto' }), {}, ana.as)
    for (const film of [FAROL, MARE])
      await ok(watch(ana.person, { film }), {}, ana.as)
    await ok(listOf('Nada', [VIDRO]), {}, ana.as)
    await ok(listOf('Toda', [FAROL]), {}, ana.as)
    await ok(listOf('Metade', [FAROL, VIDRO]), {}, ana.as)
    await ok(listOf('Quase', [FAROL, MARE, VIDRO]), {}, beto.as)

    const asked = { person: 'ana', period: 'all', of: 'filmLists' } as const
    const mine = await ok(statsEntries(asked), {}, ana.as)
    const open = await ok(
      publicStatsEntries({ ...asked, handle: 'ana', viewer: null }),
    )
    const whole = await ok(
      publicStatsEntries({
        handle: 'ana',
        viewer: null,
        period: 'all',
        of: 'progress',
      }),
    )

    expect(mine.entries.map(({ label }) => label)).toEqual([
      'Quase',
      'Metade',
      'Toda',
      'Nada',
    ])
    expect(mine.entries[0]?.progress?.by).toBe('Beto')
    expect(mine.kinds).toContain('filmLists')
    // Her own Listas stay out of her Perfil, by their address too.
    expect([open.total, open.kinds.includes('filmLists')]).toEqual([0, false])
    expect(JSON.stringify(whole)).not.toContain('filmLists')
    const key = mine.entries[0]?.key ?? ''
    const shut = await ok(
      publicStatsTitles({
        handle: 'ana',
        viewer: null,
        period: 'all',
        of: `${key}/seen`,
      }),
    )
    expect(shut.total).toBe(0)
  })
})

test('a photo where TMDB has one', async () => {
  const { ok } = useFixture()

  const photos = await ok(
    peoplePhotos({ people: ['Q9001902', HELENA, 'Q9999999'] }),
    { FILMES_TMDB_CHAVE: 'chave-de-teste', FILMES_GRAVACOES: RECORDINGS },
  )

  expect(photos).toEqual({
    Q9001902: 'https://image.tmdb.org/t/p/w185/rItAlObO77001.jpg',
    [HELENA]: null,
    Q9999999: null,
  })
})
