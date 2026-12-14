import { describe, expect, test } from 'vite-plus/test'
import {
  personSeen,
  constraintLabel,
  readConstraints,
  storedConstraints,
  billboardModel,
  recommendSession,
  type RecommendSessionRequest,
  type Vars,
  billboard,
  importTrakt,
  sessionRedoRequest,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { engineRecommendation, titles, weightsWith } from '../support.ts'
import { Effect } from 'effect'
import { RECORDINGS } from '../../sources/support.ts'
import { zipOf } from '../../imports/zip.ts'

// Only ours

// "só o que temos" (`onlyOurs`, #496): only a film offered in Brazil on one
// of the services, as a subscription, free or with ads, stays. Recorded
// TMDB offers (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix
// and Claro video (subscription), free on Pluto TV, for rent and to buy on
// Apple TV; Sal & Ferrugem and Noite de Estreia have no Brazilian offer;
// TMDB does not know the others.

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const PLUTO = 300
const APPLE = 2

const withServices = (
  fixture: Fixture,
  services?: ReadonlyArray<number>,
  vars: Vars = TMDB,
) =>
  engineRecommendation(
    fixture,
    {
      attendees: ['dono'],
      count: 100,
      ...(services && { onlyOurs: { services } }),
    },
    vars,
  )

describe('só o que temos', () => {
  test('keeps a film on one of the services, by subscription or free', async () => {
    const fixture = useFixture()

    expect(titles(await withServices(fixture, [NETFLIX]))).toEqual([
      'As Horas Lentas',
    ])
    expect(titles(await withServices(fixture, [PLUTO]))).toEqual([
      'As Horas Lentas',
    ])
  })

  test('a service counts the offers under its other TMDB id (#1186)', async () => {
    // TMDB lists Netflix under 1796 too (the recorded services): one name,
    // one service (#938).
    expect(titles(await withServices(useFixture(), [1796]))).toEqual([
      'As Horas Lentas',
    ])
  })

  test('a film only for rent or to buy on the services is out', async () => {
    const out = await withServices(useFixture(), [APPLE])

    expect(titles(out)).toEqual([])
    expect(out.constraints['only_ours']).toMatchObject({
      services: [APPLE],
      removed: expect.any(Number),
    })
  })

  test('a film with no Brazilian offer, or that TMDB does not know, is out', async () => {
    const fixture = useFixture()
    const before = titles(await withServices(fixture))
    expect(before).toEqual(
      expect.arrayContaining(['Sal & Ferrugem', 'Noite de Estreia']),
    )

    const after = titles(await withServices(fixture, [NETFLIX, 73]))

    expect(after).not.toContain('Sal & Ferrugem') // Tubi only in the US
    expect(after).not.toContain('Noite de Estreia')
  })

  test('past its own reach the film is not asked, and is out', async () => {
    const fixture = useFixture()
    // As Horas Lentas, on Netflix, is first in the order: with a reach of
    // 0 it is not asked, and cannot be confirmed.
    const weights = weightsWith(fixture, 'reach = 200', 'reach = 0')

    const out = await withServices(fixture, [NETFLIX], { ...TMDB, ...weights })

    expect(titles(out)).toEqual([])
  })

  test('without the TMDB key nothing is out, and a warning says so', async () => {
    const fixture = useFixture()
    const before = titles(await withServices(fixture, undefined, {}))

    const out = await withServices(fixture, [NETFLIX], {
      FILMES_GRAVACOES: RECORDINGS,
    })

    expect(titles(out)).toEqual(before)
    expect(out.warnings.join(' ')).toContain(
      'Só o que temos não vale nesta Recomendação',
    )
  })
})

test('the Session stores the services, and it reads "só no que vocês têm"', async () => {
  const asked = await Effect.runPromise(
    readConstraints({ onlyOurs: { services: [NETFLIX, 337, NETFLIX] } }),
  )

  expect(storedConstraints(asked)).toEqual([
    { name: 'only_ours', services: [NETFLIX, 337] },
  ])
  expect(constraintLabel({ name: 'only_ours', services: [NETFLIX] })).toBe(
    'só no que vocês têm',
  )
  const none = await Effect.runPromise(readConstraints({}))
  expect(none.map((c) => c.name)).not.toContain('only_ours')
})

describe('in a Session', () => {
  const open = (fixture: Fixture, request: RecommendSessionRequest) =>
    fixture.ok(recommendSession({ count: 5, ...request }), TMDB)

  test('is said at the top, kept by a refazer, and never relaxed', async () => {
    const fixture = useFixture()
    const session = await open(fixture, {
      attendees: ['dono'],
      onlyOurs: { services: [NETFLIX] },
    })
    const id = session.session.id

    expect(session.films.map((f) => f.title)).toEqual(['As Horas Lentas'])
    expect(session.shortfall).toMatchObject({
      asked: 5,
      found: 1,
      ours: true,
    })
    expect(session.shortfall?.relaxed ?? []).toEqual([])
    const shown = await fixture.ok(billboardModel({ session: id }))
    expect(shown.request.parts).toContain('só no que vocês têm')
    // The Falta names it: Só o que temos is what emptied the list (#500).
    expect(shown.shortfall).toBe(
      'Só 1 filme no que vocês têm passou, dos 5 pedidos.',
    )

    const redone = await open(fixture, { attendees: ['dono'], session: id })
    expect(redone.constraints['only_ours']).toMatchObject({
      services: [NETFLIX],
    })
    expect(redone.films.map((f) => f.title)).toEqual(['As Horas Lentas'])
  })

  test('no services on a refazer turns it off', async () => {
    const fixture = useFixture()
    const session = await open(fixture, {
      attendees: ['dono'],
      onlyOurs: { services: [NETFLIX] },
    })

    const redone = await open(fixture, {
      attendees: ['dono'],
      session: session.session.id,
      onlyOurs: { services: [] },
    })

    expect(redone.constraints).not.toHaveProperty('only_ours')
    expect(redone.films).toHaveLength(5)
  })
})

// Watchlist only

// "das nossas listas" (`watchlistOnly`, #504): only the film on some
// Presente's current Watchlist stays. Teo puts Jardim Suspenso and Dia de
// Feira on his Trakt watchlist, Iara puts Dia de Feira and Piada Pronta on
// hers. A Já visto takes the film off her list (as the Watchlist signal
// reads it), but the film stays while it is on the other's.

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
