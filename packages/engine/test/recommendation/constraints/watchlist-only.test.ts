// "das nossas listas" (`watchlistOnly`, #504): only the film on some
// Presente's current Watchlist stays. Teo puts Jardim Suspenso and Dia de
// Feira on his Trakt watchlist, Iara puts Dia de Feira and Piada Pronta on
// hers. A Já visto takes the film off her list (as the Watchlist signal
// reads it), but the film stays while it is on the other's.

import { expect, test } from 'vite-plus/test'
import {
  billboard,
  constraintLabel,
  importTrakt,
  personSeen,
  readConstraints,
  recommendSession,
  sessionRedoRequest,
  storedConstraints,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { zipOf } from '../../imports/zip.ts'
import { engineRecommendation, titles } from '../support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const JARDIM = 'tt9000301'
const FEIRA = 'tt9001101'
const PIADA = 'tt9005602'

const onTrakt = (imdb: string, rank: number) => ({
  rank,
  id: 7000 + rank,
  listed_at: '2025-03-10T21:00:00.000Z',
  notes: null,
  type: 'movie',
  movie: { title: imdb, year: 2017, ids: { imdb } },
})

const watchlistOf = (fixture: Fixture, person: string, films: string[]) =>
  fixture.ok(
    importTrakt({
      person,
      original: `trakt-${person}.zip`,
      content: zipOf([
        [
          'trakt-export/watchlist.json',
          JSON.stringify(films.map((f, i) => onTrakt(f, i + 1))),
        ],
      ]),
      author: AUTHOR,
    }),
  )

const withLists = async (fixture: Fixture) => {
  await watchlistOf(fixture, 'teo', [JARDIM, FEIRA])
  await watchlistOf(fixture, 'iara', [FEIRA, PIADA])
  return fixture
}

const both = (fixture: Fixture) =>
  engineRecommendation(fixture, {
    attendees: ['teo', 'iara'],
    count: 100,
    watchlistOnly: true,
  })

test('only the films on either Presente watchlist pass', async () => {
  const out = await both(await withLists(useFixture()))

  expect(titles(out).toSorted()).toEqual([
    'Dia de Feira',
    'Jardim Suspenso',
    'Piada Pronta',
  ])
  expect(out.constraints['watchlist_only']?.['removed']).toBeGreaterThan(0)
})

test('a film she has seen leaves her list, but stays on the other one', async () => {
  const fixture = await withLists(useFixture())
  await fixture.ok(personSeen({ person: 'teo', film: JARDIM }))
  await fixture.ok(personSeen({ person: 'teo', film: FEIRA }))

  expect(titles(await both(fixture)).toSorted()).toEqual([
    'Dia de Feira',
    'Piada Pronta',
  ])
})

test('a Presente with no watchlist adds nothing', async () => {
  const fixture = await withLists(useFixture())

  const out = await engineRecommendation(fixture, {
    attendees: ['teo', 'vera'],
    count: 100,
    watchlistOnly: true,
  })

  expect(titles(out).toSorted()).toEqual(['Dia de Feira', 'Jardim Suspenso'])
})

test('reads as "só das listas" and is stored', async () => {
  const fixture = useFixture()
  const read = await fixture.ok(readConstraints({ watchlistOnly: true }))
  const stored = storedConstraints(read)

  expect(stored).toEqual([{ name: 'watchlist_only' }])
  expect(constraintLabel({ name: 'watchlist_only' })).toBe('só das listas')
  const off = await fixture.ok(readConstraints({ watchlistOnly: false }))
  expect(off.map((c) => c.name)).not.toContain('watchlist_only')
})

test('the Session stores it, a redo keeps it, and the Cartaz says how many came from the lists', async () => {
  const fixture = await withLists(useFixture())
  const first = await fixture.ok(
    recommendSession({
      attendees: ['teo', 'iara'],
      count: 10,
      watchlistOnly: true,
    }),
  )
  const cartaz = await fixture.ok(billboard({ session: first.session.id }))

  expect(first.shortfall).toMatchObject({ asked: 10, found: 3, lists: true })
  expect(cartaz.billboard.shortfall).toBe(
    'Só 3 filmes das listas passaram, dos 10 pedidos.',
  )
  const redo = await fixture.ok(sessionRedoRequest(first.session.id))
  expect(redo.watchlistOnly).toBe(true)
  const again = await fixture.ok(recommendSession(redo))
  expect(again.films.map((f) => f.title).toSorted()).toEqual(
    first.films.map((f) => f.title).toSorted(),
  )
})

test('one film from the lists, and none', async () => {
  const fixture = useFixture()
  await watchlistOf(fixture, 'teo', [JARDIM])
  const strip = async (attendees: string[]) => {
    const out = await fixture.ok(
      recommendSession({ attendees, count: 5, watchlistOnly: true }),
    )
    return (await fixture.ok(billboard({ session: out.session.id }))).billboard
      .shortfall
  }

  expect(await strip(['teo'])).toBe(
    'Só 1 filme das listas passou, dos 5 pedidos.',
  )
  expect(await strip(['vera'])).toBe(
    'Nenhum filme das listas passou nas Restrições.',
  )
})
