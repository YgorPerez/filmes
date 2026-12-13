// "só o que temos" (`onlyOurs`, #496): only a film offered in Brazil on one
// of the services, as a subscription, free or with ads, stays. Recorded
// TMDB offers (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix
// and Claro video (subscription), free on Pluto TV, for rent and to buy on
// Apple TV; Sal & Ferrugem and Noite de Estreia have no Brazilian offer;
// TMDB does not know the others.

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  constraintLabel,
  readConstraints,
  recommendSession,
  storedConstraints,
  type RecommendSessionRequest,
  type Vars,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { RECORDINGS } from '../../sources/support.ts'
import { engineRecommendation, titles, weightsWith } from '../support.ts'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const PLUTO = 300
const APPLE = 2

const all = (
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

    expect(titles(await all(fixture, [NETFLIX]))).toEqual(['As Horas Lentas'])
    expect(titles(await all(fixture, [PLUTO]))).toEqual(['As Horas Lentas'])
  })

  test('a service counts the offers under its other TMDB id (#1186)', async () => {
    // TMDB lists Netflix under 1796 too (the recorded services): one name,
    // one service (#938).
    expect(titles(await all(useFixture(), [1796]))).toEqual(['As Horas Lentas'])
  })

  test('a film only for rent or to buy on the services is out', async () => {
    const out = await all(useFixture(), [APPLE])

    expect(titles(out)).toEqual([])
    expect(out.constraints['only_ours']).toMatchObject({
      services: [APPLE],
      removed: expect.any(Number),
    })
  })

  test('a film with no Brazilian offer, or that TMDB does not know, is out', async () => {
    const fixture = useFixture()
    const before = titles(await all(fixture))
    expect(before).toEqual(
      expect.arrayContaining(['Sal & Ferrugem', 'Noite de Estreia']),
    )

    const after = titles(await all(fixture, [NETFLIX, 73]))

    expect(after).not.toContain('Sal & Ferrugem') // Tubi only in the US
    expect(after).not.toContain('Noite de Estreia')
  })

  test('past its own reach the film is not asked, and is out', async () => {
    const fixture = useFixture()
    // As Horas Lentas, on Netflix, is first in the order: with a reach of
    // 0 it is not asked, and cannot be confirmed.
    const weights = weightsWith(fixture, 'reach = 200', 'reach = 0')

    const out = await all(fixture, [NETFLIX], { ...TMDB, ...weights })

    expect(titles(out)).toEqual([])
  })

  test('without the TMDB key nothing is out, and a warning says so', async () => {
    const fixture = useFixture()
    const before = titles(await all(fixture, undefined, {}))

    const out = await all(fixture, [NETFLIX], {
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
    expect(session.shortfall).toMatchObject({ asked: 5, found: 1, ours: true })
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
