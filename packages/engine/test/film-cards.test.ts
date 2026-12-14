// The public card of a film (#275): what the Link da Sessão shows the
// Presentes, with no Evidence or Nota prevista. Since #573 it carries the
// Ficha técnica, catalog facts only.
import { expect, onTestFinished, test } from 'vite-plus/test'
import { filmCards, filmTileMeta, makeEngine } from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { measureQueries } from './measure-queries.ts'
import { RECORDED } from './sources/support.ts'

test('each film’s card, in the order asked; an id out of the Catálogo is left out', async () => {
  const fixture = useFixture()

  const cards = await fixture.ok(
    filmCards(['tt9001901', 'tt0000000', 'tt9000102']),
  )

  expect(cards.map((c) => c.id)).toEqual(['tt9001901', 'tt9000102'])
  expect(cards[1]).toMatchObject({
    id: 'tt9000102',
    title: 'Maré Baixa',
    year: 2015,
  })
  // The IMDb chip says the votes too, as the Cartaz's (#1288).
  expect(cards[1]?.votesText).toMatch(/^\d/u)
  for (const card of cards)
    expect(Object.keys(card).sort()).toEqual([
      'ageRating',
      'details',
      'duration',
      'endYear',
      'genres',
      'id',
      'imdbRating',
      'kind',
      'originalTitle',
      'poster',
      'seasons',
      'synopsis',
      'title',
      'votesText',
      'year',
    ])
})

test('the card carries the Ficha técnica and its age rating, from the recordings', async () => {
  const fixture = useFixture()

  const [withWikidata, withTmdb] = await fixture.ok(
    filmCards(['tt9055801', 'tt9055802']),
    RECORDED,
  )

  // Wikidata's ClassInd 14; TMDB's cast and backdrop.
  expect(withWikidata?.ageRating).toBe('14')
  expect(withWikidata?.details).toMatchObject({
    id: 'tt9055801',
    ageRating: '14',
    backdrop: 'https://image.tmdb.org/t/p/w1280/fIcHaB.jpg',
  })
  expect(withWikidata?.details.cast[0]).toMatchObject({
    name: 'Zeca Prates',
    character: 'Tomé',
  })
  // No ClassInd in Wikidata: TMDB's BR certification.
  expect(withTmdb?.ageRating).toBe('10')
  expect(withTmdb?.details.ageRatingSource).toBe('TMDB')
})

test('filmTileMeta returns batched title and w342 poster in 1 SQLite query', async () => {
  const fixture = useFixture()
  const ids = ['tt9055801', 'tt0000000', 'tt9000102']

  const cards = await fixture.ok(filmCards(ids), RECORDED)
  const tiles = await fixture.ok(filmTileMeta(ids), RECORDED)
  expect(tiles.map((t) => t.id)).toEqual(['tt9055801', 'tt9000102'])
  expect(tiles).toEqual(
    cards.map((c) => ({
      id: c.id,
      title: c.title,
      poster: c.poster,
    })),
  )
  const engine = makeEngine({ ...fixture.vars, ...RECORDED })
  onTestFinished(() => engine.dispose())
  // First call opens the pooled connection (1 PRAGMA user_version + 1 SELECT);
  // second call reuses the pooled connection (1 SELECT) -> 3 queries total.
  const counts = await measureQueries(
    () => Promise.resolve(),
    async () => {
      await engine.run(filmTileMeta(ids))
      await engine.run(filmTileMeta(ids))
    },
  )
  expect(counts.filmesQueries).toBe(3)
})
