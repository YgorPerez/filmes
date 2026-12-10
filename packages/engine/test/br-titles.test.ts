// The Brazilian title first in every output that names a film (#470, map
// #451): `title` is `titulo_br`, else TMDB's pt-BR title, else the
// original; `originalTitle` is the original when it differs, else null.
import { expect, test } from 'vite-plus/test'
import {
  addToHouseholdList,
  billboardModel,
  filmCard,
  filmCards,
  listCreate,
  listGet,
  listSessions,
  personState,
  personView,
  ratingQueue,
  readHouseholdList,
  recommendSession,
  recordFeedback,
  yearInReview,
} from '../src/index.ts'
import { doc, useFixture } from './fixture.ts'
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

// #1034: the screens the personas found with the Catálogo's title.

test('a Lista and the Casa’s Queremos ver show the Brazilian title', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)
  const as = { owner: 'bruno' }

  const created = await fixture.ok(
    listCreate({ title: 'Faróis', items: [{ film: 'tt9000101' }] }),
    vars,
    as,
  )
  await fixture.ok(
    addToHouseholdList({ household: 'casa-do-bruno', film: 'tt9000101' }),
    vars,
    as,
  )
  const list = await fixture.ok(
    listGet({ id: created.id, viewer: 'bruno' }),
    vars,
    as,
  )
  const household = await fixture.ok(
    readHouseholdList({ household: 'casa-do-bruno' }),
    vars,
    as,
  )

  expect(list.items.map((i) => i.title)).toEqual(['O Farol'])
  expect(household.films.map((f) => f.title)).toEqual(['O Farol'])
})

test('Meu gosto names a film by the Brazilian title, whatever label her file kept', async () => {
  const fixture = useFixture()
  // Written while the Catálogo had no Brazilian title: the file keeps
  // "O Farol de Areia".
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'adora filme de farol',
      source: 'conversa',
      reaction: 'like',
      target: 'tt9000101',
    }),
  )
  const vars = await titledCatalog(fixture, FAROL)

  const view = await fixture.ok(personView('bruno'), vars)

  expect(
    view.stated.find((s) => s.text === 'adora filme de farol')?.label,
  ).toBe('O Farol')
})

test('the Sessões list names the chosen film from the Catálogo, or nothing when it has none', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)
  const told = (chosen: string) =>
    '---\ndate: 2026-11-18\nattendees: [bruno]\nrule: {name: default}\n' +
    'recommendation: [{position: 1, id: tt9000302, title: Casa Cheia}]\n' +
    `chosen: ${chosen}\nfeedback: {recorded_on: 2026-11-19, reactions: []}\n---\n`
  fixture.docs.write(doc('sessions', '2026-11-18-bruno.md'), told('tt9000101'))
  fixture.docs.write(
    doc('sessions', '2026-11-17-bruno.md'),
    told('tt0000001').replace('2026-11-18', '2026-11-17'),
  )

  const { sessions } = await fixture.ok(listSessions, vars)

  expect(sessions.map((s) => [s.id, s.chosenTitle])).toEqual([
    ['2026-11-18-bruno', 'O Farol'],
    ['2026-11-17-bruno', null],
  ])
})

test('the Sessões list names the chosen film by the Brazilian title, whatever title a version stored', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)
  // Written before #470: the version kept the original title.
  fixture.docs.write(
    doc('sessions', '2026-11-18-bruno.md'),
    '---\ndate: 2026-11-18\nattendees: [bruno]\nrule: {name: default}\n' +
      'recommendation: [{position: 1, id: tt9000101, title: The Sand Lighthouse}]\n' +
      'chosen: tt9000101\nfeedback: {recorded_on: 2026-11-19, reactions: []}\n---\n',
  )

  const { sessions } = await fixture.ok(listSessions, vars)

  expect(sessions.find((s) => s.id === '2026-11-18-bruno')?.chosenTitle).toBe(
    'O Farol',
  )
})

test('the Trazer de volta band names a film the Restrição took by the Brazilian title', async () => {
  const fixture = useFixture()
  // Pequenos Milagres has "sad" by 5 users: nada triste takes it out.
  const vars = await titledCatalog(fixture, {
    originals: { tt9000601: 'Little Miracles' },
    titles: [['tt9000601', 'Pequenos Milagrinhos', 'IMDb BR']],
  })
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['dono'], noSad: true }),
    vars,
  )

  const model = await fixture.ok(billboardModel({ session: session.id }), vars)

  const films = (model.removed ?? []).flatMap((group) => group.films)
  expect(films.find((film) => film.id === 'tt9000601')?.title).toBe(
    'Pequenos Milagrinhos',
  )
})

test('the Retrospectiva names the Filme escolhido she liked most by the Brazilian title, in a Session recorded before', async () => {
  const fixture = useFixture()
  const december = { FILMES_HOJE: '2026-12-02' }
  const { session, films } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    december,
    { owner: 'bruno' },
  )
  const film = films[0]!.id
  await fixture.ok(
    recordFeedback({ session: session.id, film, ratings: ['bruno=4.5'] }),
    december,
    { owner: 'bruno' },
  )
  // The Session kept the Catálogo's title; the Catálogo now has a BR one.
  const vars = await titledCatalog(fixture, {
    originals: { [film]: 'An Original Title' },
    titles: [[film, 'Um Título Brasileiro', 'IMDb BR']],
  })

  const review = await fixture.ok(
    yearInReview({ person: 'bruno', year: 2026 }),
    { ...december, ...vars },
    { owner: 'bruno' },
  )

  expect(review.favouriteChoice).toMatchObject({
    film,
    title: 'Um Título Brasileiro',
  })
})
