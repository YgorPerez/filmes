import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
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
  recommendSession,
  searchCatalog,
  titleSuggestions,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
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

/** Makes a Candidate of the fixture an anime: one it has is below the votes. */
function makeAnime(fixture: Fixture, id: string) {
  using db = new DatabaseSync(fixture.database)
  db.prepare("INSERT INTO generos_imdb VALUES (?, 9, 'Animation')").run(id)
  db.prepare("INSERT OR REPLACE INTO main_countries VALUES (?, 'Q17')").run(id)
}

describe('whether a Título is an anime', () => {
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
    const show = await fixture.ok(
      searchCatalog({ query: 'Pequenos Espíritos' }),
    )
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
})
