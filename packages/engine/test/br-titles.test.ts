// The Brazilian title first in every output that names a film (#470, map
// #451): `title` is `titulo_br`, else TMDB's pt-BR title, else the
// original; `originalTitle` is the original when it differs, else null.
import { expect, test } from 'vite-plus/test'
import { filmCard, filmCards, personView, ratingQueue } from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { engineRecommendation, evidenceOf } from './recommendation/support.ts'
import { titledCatalog } from './titled-catalog.ts'

/** O Farol de Areia with an original title and an IMDb BR title. */
const FAROL = {
  originals: { tt9000101: 'The Sand Lighthouse' },
  titles: [['tt9000101', 'O Farol', 'IMDb BR']] as const,
}

test('a film with a Brazilian title shows it, with the original below', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const card = await fixture.ok(filmCard({ film: 'tt9000101' }), vars)
  const plain = await fixture.ok(filmCard({ film: 'tt9000102' }), vars)

  expect([card.title, card.originalTitle]).toEqual([
    'O Farol',
    'The Sand Lighthouse',
  ])
  expect([plain.title, plain.originalTitle]).toEqual(['Maré Baixa', null])
})

test('the public card of the Link da Sessão too', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const cards = await fixture.ok(filmCards(['tt9000101', 'tt9000102']), vars)

  expect(cards.map((c) => [c.title, c.originalTitle])).toEqual([
    ['O Farol', 'The Sand Lighthouse'],
    ['Maré Baixa', null],
  ])
})

test('the Recomendação names the film and the seed film by it', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const out = await engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 100 },
    vars,
  )

  const farol = out.films.find((f) => f.id === 'tt9000101')
  expect([farol?.title, farol?.originalTitle]).toEqual([
    'O Farol',
    'The Sand Lighthouse',
  ])
  expect(out.films.find((f) => f.id === 'tt9000102')?.originalTitle).toBeNull()
  expect(evidenceOf(out, 'Maré Cheia', 'bruno')[0]?.[0]).toBe(
    'deu 10 de 10 a O Farol (2012), também escrito por Ana Ruiz',
  )
})

test('the Notas and the Fila show the Brazilian title', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const view = await fixture.ok(personView('bruno'), vars)
  const queue = await fixture.ok(
    ratingQueue({ person: 'teo', limit: 200 }),
    vars,
  )

  expect(view.ratings?.find((r) => r.filmId === 'tt9000101')?.title).toBe(
    'O Farol',
  )
  const farol = queue.films.find((f) => f.id === 'tt9000101')
  expect([farol?.title, farol?.originalTitle]).toEqual([
    'O Farol',
    'The Sand Lighthouse',
  ])
})
