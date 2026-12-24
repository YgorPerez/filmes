import { expect, test } from 'vite-plus/test'
import {
  history,
  listCreate,
  listGet,
  namePage,
  nominationCheck,
  recommendSession,
  searchCatalog,
  searchTitles,
  type CatalogSearchRequest,
} from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { watch } from './social/watch.ts'

// Anime as a choice (#3189, spec #3166, D29): wherever a read narrows its titles by kind, Anime is one of the kinds, and
// a read says which kinds are worth offering. Lanterna do Vale is an anime film, Pequenos Espíritos an anime series,
// Caixa de Lápis a film that is no anime.
const ANIME_FILM = 'tt9271301'
const ANIME_SHOW = 'tt9271302'
const FILM = 'tt9271303'

test('her Diário keeps the kinds asked for, and says which it has', async () => {
  const fixture = useFixture()
  for (const [film, day] of [
    [ANIME_FILM, '2026-11-01'],
    [ANIME_SHOW, '2026-11-02'],
    [FILM, '2026-11-03'],
  ] as const)
    await fixture.ok(watch('bruno', { film, watched: day }))
  const read = async (kinds?: Parameters<typeof history>[0]['kinds']) => {
    const page = await fixture.ok(
      history({ person: 'bruno', viewer: 'bruno', limit: 100, kinds }),
    )
    const own = [ANIME_FILM, ANIME_SHOW, FILM]
    return {
      ...page,
      films: page.items.map((i) => i.film).filter((id) => own.includes(id)),
    }
  }

  const all = await read()
  expect(all.films).toEqual([FILM, ANIME_SHOW, ANIME_FILM])
  expect(all.kinds).toEqual(['film', 'show', 'anime'])

  const anime = await read({ include: ['anime'] })
  expect(anime.films).toEqual([ANIME_SHOW, ANIME_FILM])
  expect(anime.total).toBe(2)
  // The counts and the kinds are of the whole Diário, whatever is asked.
  expect(anime.counts).toEqual(all.counts)
  expect(anime.kinds).toEqual(all.kinds)

  expect((await read({ include: ['show'], exclude: ['anime'] })).films).toEqual(
    [],
  )
  expect((await read({ exclude: ['anime'] })).films).toEqual([FILM])
})

test('the pages of a cut Diário follow one another', async () => {
  const fixture = useFixture()
  await fixture.ok(watch('bruno', { film: ANIME_FILM, watched: '2026-11-01' }))
  await fixture.ok(watch('bruno', { film: FILM, watched: '2026-11-02' }))
  await fixture.ok(watch('bruno', { film: ANIME_SHOW, watched: '2026-11-03' }))
  const page = (before?: string) =>
    fixture.ok(
      history({
        person: 'bruno',
        viewer: 'bruno',
        limit: 1,
        before,
        kinds: { include: ['anime'] },
      }),
    )

  const first = await page()
  const second = await page(first.next!)
  expect([...first.items, ...second.items].map((i) => i.film)).toEqual([
    ANIME_SHOW,
    ANIME_FILM,
  ])
  expect(second.next).toBeNull()
})

test('a Diário with no anime does not offer it', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(history({ person: 'bruno', viewer: 'bruno' }))

  expect(page.kinds).not.toContain('anime')
})

test('a title search finds films, series and anime in one list', async () => {
  const fixture = useFixture()
  const search = async (query: string, limit?: number) =>
    (await fixture.ok(searchTitles({ query, limit }))).titles

  expect((await search('Pequenos Espíritos'))[0]).toMatchObject({
    id: ANIME_SHOW,
    kind: 'show',
    anime: true,
    exact: true,
    directors: [],
  })
  expect((await search('Lanterna do Vale'))[0]).toMatchObject({
    id: ANIME_FILM,
    kind: 'film',
    anime: true,
  })
  expect((await search(ANIME_SHOW)).map((t) => t.id)).toEqual([ANIME_SHOW])

  const mixed = await search('estação', 30)
  expect(new Set(mixed.map((title) => title.kind))).toEqual(
    new Set(['film', 'show']),
  )
  expect(await search('estação', 2)).toEqual(mixed.slice(0, 2))
})

test('the Catálogo search takes anime as a kind', async () => {
  const fixture = useFixture()
  const search = (kinds: CatalogSearchRequest['kinds'], query = 'a') =>
    fixture.ok(searchCatalog({ query, kinds, limit: 30 }))

  const film = await search(['anime'], 'Lanterna do Vale')
  const show = await search(['anime'], 'Pequenos Espíritos')
  const other = await search(['anime'], 'Caixa de Lápis')
  expect(film.films.map((f) => f.id)).toEqual([ANIME_FILM])
  expect(show.shows.map((s) => s.id)).toEqual([ANIME_SHOW])
  expect([...other.films, ...other.shows]).toEqual([])
  // With films, the anime adds only the series.
  const both = await search(['film', 'anime'], 'Caixa de Lápis')
  expect(both.films.map((f) => f.id)).toEqual([FILM])
})

test('each title of a List and of a name says its kind', async () => {
  const fixture = useFixture()
  const as = { owner: 'bruno' }
  const made = await fixture.ok(
    listCreate({
      title: 'De tudo',
      items: [ANIME_FILM, ANIME_SHOW, FILM].map((film) => ({ film })),
    }),
    {},
    as,
  )
  const list = await fixture.ok(
    listGet({ id: made.id, viewer: 'bruno' }),
    {},
    as,
  )

  expect(list.items.map(({ kind, anime }) => ({ kind, anime }))).toEqual([
    { kind: 'film', anime: true },
    { kind: 'show', anime: true },
    { kind: 'film', anime: undefined },
  ])
  // Rita Lobo is in a series and in films.
  const name = await fixture.ok(namePage({ id: 'Q9001902' }))
  const kinds = name.roles.flatMap(({ films }) => films.map((f) => f.kind))
  expect(new Set(kinds)).toEqual(new Set(['film', 'show']))
})

test('a Sessão of films refuses the nomination of a series, and says why', async () => {
  const fixture = useFixture()
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['bruno'], count: 3 }),
  )

  const { refusals } = await fixture.ok(
    nominationCheck({
      session: session!.id,
      person: 'bruno',
      films: [ANIME_SHOW, 'tt9050701'],
    }),
  )

  expect(refusals.map(({ why }) => why)).toEqual([
    'é uma série, e a lista é de filmes',
    'é uma série, e a lista é de filmes',
  ])
})
