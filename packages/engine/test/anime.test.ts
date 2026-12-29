import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parse } from 'smol-toml'
import { expect, test } from 'vite-plus/test'
import {
  billboardModel,
  browseCatalog,
  favoriteChoices,
  filmCard,
  filmCards,
  filmPage,
  filmTileMeta,
  history,
  listsWithFilm,
  personCreate,
  recommend,
  recommendSession,
  searchCatalog,
  statsTitles,
  titleSuggestions,
  yearInReview,
} from '../src/index.ts'
import { ROOT, useFixture } from './fixture.ts'
import { makeAnimation, makeAnime } from './make-anime.ts'
import { watch } from './social/watch.ts'

// Anime (#3188, spec #3166, D29): every Título the engine returns says whether it is one, by the glossary's
// definition, and still is a film or a Série de TV. The fixture's: Lanterna do Vale (a film of Japan), Pequenos
// Espíritos (a Série in Japanese); Caixa de Lápis is an animation in Portuguese, and Chuva em Quioto is in Japanese
// and no animation.
const FILM = 'tt9271301'
const SHOW = 'tt9271302'
const ANIMATION = 'tt9271303'
const JAPANESE = 'tt9115502'
const ALL = [FILM, SHOW, ANIMATION, JAPANESE]

const KINDS = [
  { id: FILM, kind: 'film', anime: true },
  { id: SHOW, kind: 'show', anime: true },
  { id: ANIMATION, kind: 'film', anime: undefined },
  { id: JAPANESE, kind: 'film', anime: undefined },
]

type Named = {
  readonly id?: string
  readonly film?: string
  readonly kind: 'film' | 'show'
  readonly anime?: true
}

const kindsOf = (titles: readonly Named[]) =>
  titles.map(({ id, film, kind, anime }) => ({ id: id ?? film, kind, anime }))

test('a page of the Catálogo, the tiles and the cards say it', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(browseCatalog({ kind: 'anime' }))
  const tiles = await fixture.ok(filmTileMeta(ALL))
  const cards = await fixture.ok(filmCards(ALL))

  expect(page.films.map((f) => [f.id, f.kind, f.anime])).toEqual([
    [SHOW, 'show', true],
    [FILM, 'film', true],
  ])
  expect(kindsOf(tiles)).toEqual(KINDS)
  expect(kindsOf(cards)).toEqual(KINDS)
})

test("the title's page and its card say it", async () => {
  const fixture = useFixture()

  const pages = []
  const cards = []
  for (const id of ALL) {
    pages.push(await fixture.ok(filmPage({ id })))
    cards.push(await fixture.ok(filmCard({ film: id })))
  }

  expect(kindsOf(pages)).toEqual(KINDS)
  expect(kindsOf(cards)).toEqual(KINDS)
})

test('the searches say it', async () => {
  const fixture = useFixture()

  const film = await fixture.ok(searchCatalog({ query: 'Lanterna do Vale' }))
  const show = await fixture.ok(searchCatalog({ query: 'Pequenos Espíritos' }))
  const other = await fixture.ok(searchCatalog({ query: 'Caixa de Lápis' }))
  const typed = await fixture.ok(
    titleSuggestions(['bruno'], 'Pequenos Espíritos'),
  )
  const picked = await fixture.ok(
    favoriteChoices({ person: 'bruno', query: 'Pequenos Espíritos' }),
    {},
    { owner: 'bruno' },
  )

  expect(film.films[0]).toMatchObject({ id: FILM, anime: true })
  expect(show.shows[0]).toMatchObject({ id: SHOW, anime: true })
  expect(other.films[0]).toMatchObject({ id: ANIMATION })
  expect(other.films[0]).not.toHaveProperty('anime')
  expect(typed[0]).toMatchObject({ id: SHOW, kind: 'show', anime: true })
  expect(picked.titles[0]).toMatchObject({ film: SHOW, anime: true })
})

test('her Histórico and the Listas with a title say it', async () => {
  const fixture = useFixture()
  const as = { owner: 'bruno' }
  await fixture.ok(watch('bruno', { film: FILM }), {}, as)

  const seen = await fixture.ok(
    history({ person: 'bruno', viewer: 'bruno' }),
    {},
    as,
  )
  const lists = await fixture.ok(
    listsWithFilm({ film: SHOW, viewer: 'bruno' }),
    {},
    as,
  )

  expect(seen.items.find((item) => item.film === FILM)).toMatchObject({
    kind: 'film',
    anime: true,
  })
  expect(lists).toMatchObject({ kind: 'show', anime: true })
})

test('a Recomendação and its Cartaz say it, with the seasons of a Série', async () => {
  const fixture = useFixture()
  const before = await fixture.ok(
    recommendSession({ attendees: ['bruno'], kind: 'show' }),
  )
  const shows = before.films.map((film) => film.id)
  expect(before.films[0]).not.toHaveProperty('anime')
  makeAnime(fixture, shows[0]!)

  const { session, films } = await fixture.ok(
    recommendSession({ attendees: ['bruno'], kind: 'show' }),
  )
  const cartaz = await fixture.ok(billboardModel({ session: session!.id }))

  expect(films.find((film) => film.id === shows[0])?.anime).toBe(true)
  const card = cartaz.films.find((film) => film.id === shows[0])
  expect(card?.anime).toBe(true)
  expect(card?.show).toMatch(/^anime · \d+ temporadas?/)
})

// Donghua and aeni (#4186, spec #4183): the same word for the animation of China, Taiwan, Hong Kong and South Korea.
test.each([
  ['in Japanese', { language: 'Q5287' }, true],
  ['in Chinese', { language: 'Q7850' }, true],
  ['in Mandarin', { language: 'Q9192' }, true],
  ['in Cantonese', { language: 'Q9186' }, true],
  ['in Korean', { language: 'Q9176' }, true],
  ['of Japan', { country: 'Q17' }, true],
  ['of China', { country: 'Q148' }, true],
  ['of Taiwan', { country: 'Q865' }, true],
  ['of Hong Kong', { country: 'Q8646' }, true],
  ['of South Korea', { country: 'Q884' }, true],
  ['in English', { language: 'Q1860' }, undefined],
  ['of Thailand', { country: 'Q869' }, undefined],
  ['of North Korea', { country: 'Q423' }, undefined],
] as const)('an animation %s', async (_, from, anime) => {
  const fixture = useFixture()
  makeAnimation(fixture, ANIMATION, from)

  const [card] = await fixture.ok(filmCards([ANIMATION]))
  const page = await fixture.ok(browseCatalog({ kind: 'anime' }))

  expect(card?.anime).toBe(anime)
  expect(page.films.some((f) => f.id === ANIMATION)).toBe(anime === true)
})

test('a film in Chinese or of South Korea that is no animation is no anime', async () => {
  const fixture = useFixture()
  makeAnimation(fixture, JAPANESE, { language: 'Q9192', country: 'Q884' })
  using db = new DatabaseSync(fixture.database)
  db.prepare('DELETE FROM generos_imdb WHERE filme_id = ?').run(JAPANESE)

  const [card] = await fixture.ok(filmCards([JAPANESE]))

  expect(card).not.toHaveProperty('anime')
})

// Wikidata says "standard Mandarin" or "British Hong Kong" of many titles, and Explorar already joins those to the
// language and the country (`config/origins.toml`). The rule has to know every one of them.
test('a variant that Explorar joins to one of them counts too', async () => {
  const fixture = useFixture()
  const origins = parse(
    readFileSync(join(ROOT, 'config', 'origins.toml'), 'utf8'),
  ) as Record<
    'languages' | 'countries',
    { joined: { id: string; with: string[] }[] }
  >
  const variants = (field: 'languages' | 'countries', wholes: string[]) =>
    origins[field].joined
      .filter((one) => wholes.includes(one.id))
      .flatMap((one) => [one.id, ...one.with])
  // Mandarin, Cantonese, Hokkien, Hakka and Wu; China, Hong Kong and Japan.
  const froms = [
    ...variants('languages', [
      'Q9192',
      'Q9186',
      'Q36778',
      'Q33375',
      'Q34290',
    ]).map((language) => ({ language })),
    ...variants('countries', ['Q148', 'Q8646', 'Q17']).map((country) => ({
      country,
    })),
  ]

  const missed = []
  for (const from of froms) {
    makeAnimation(fixture, ANIMATION, from)
    const [card] = await fixture.ok(filmCards([ANIMATION]))
    if (card?.anime !== true) missed.push(from)
  }

  expect(froms.length).toBeGreaterThan(25)
  expect(missed).toEqual([])
})

// Every place that cuts by Anime (#4186): a donghua series and an aeni film are in it with no rule of their own.
test('Explorar, the request, Diário, Estatísticas and Retrospectiva count them', async () => {
  const fixture = useFixture()
  const donghua = 'tt9050702'
  const aeni = 'tt9000101'
  makeAnimation(fixture, donghua, { language: 'Q9192' })
  makeAnimation(fixture, aeni, { country: 'Q884' })
  await fixture.ok(personCreate({ name: 'Olga' }))
  await fixture.ok(watch('olga', { film: aeni, watched: '2025-03-10' }))
  await fixture.ok(watch('olga', { film: donghua, watched: '2025-03-11' }))
  const asked = { attendees: ['bruno'], anime: true, unseen: false }
  const of = { person: 'olga', kind: 'anime' } as const

  const explore = await fixture.ok(browseCatalog({ kind: 'anime' }))
  const shows = await fixture.ok(recommend({ ...asked, kind: 'show' }))
  const films = await fixture.ok(recommend(asked))
  const diary = await fixture.ok(
    history({ person: 'olga', viewer: 'olga', kinds: { include: ['anime'] } }),
  )
  const stats = await fixture.ok(
    statsTitles({ ...of, period: 'all', of: 'total' }),
  )
  const year = await fixture.ok(yearInReview({ ...of, year: 2025 }))

  expect(explore.films.map((f) => f.id)).toEqual(
    expect.arrayContaining([donghua, aeni]),
  )
  expect(shows.films.map((f) => f.id)).toEqual([donghua])
  expect(films.films.map((f) => f.id)).toEqual([aeni])
  expect(diary.items.map((i) => i.film)).toEqual([donghua, aeni])
  expect(stats.titles.map((t) => t.id)).toContain(aeni)
  expect(year.highlights.first).toMatchObject({ filmId: aeni, anime: true })
})
