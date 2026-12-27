// The people and the studios only TMDB has, through the MCP (#3820): found by
// name, in the filters, in a Sessão, and in her Vetos and Declarados.

import assert from 'node:assert/strict'
import { personVeto } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import {
  HELENA,
  HELENAS,
  match,
  NILO,
  NILOS,
  NINE,
  NINES,
  type Tmdb,
  useCredits,
} from '../../engine/test/tmdb-support.ts'
import { connect } from './connect.ts'

const asTeo = (tmdb: Tmdb) => connect(tmdb.fixture, 'teo', tmdb.vars)
const idsOf = (films: ReadonlyArray<{ id: string }>) =>
  films.map(({ id }) => id).toSorted()

const targetsOf = (items: ReadonlyArray<{ target: string }>) =>
  items.map(({ target }) => target)

describe('someone only TMDB has', () => {
  test('is found by name, and by it is in the filters and in a Sessão', async () => {
    const c = await asTeo(await useCredits())

    const { people } = await c.ok('search_catalog', { query: 'nilo faria' })
    const browse = async (include: object) =>
      idsOf((await c.ok('browse_catalog', { include })).films)
    const session = await c.ok('recommend', {
      attendees: ['teo'],
      withPeople: ['Nilo Faria'],
    })

    assert.deepEqual(idsOf(people), [NILO])
    assert.deepEqual(await browse({ people: ['Nilo Faria'] }), NILOS)
    assert.deepEqual(await browse({ studios: ['casa nove'] }), NINES)
    assert.deepEqual(await browse({ studios: [NINE] }), NINES)
    assert.deepEqual(idsOf(session.films), NILOS)
  })

  test('never makes a known name doubtful; two of TMDB alone do', async () => {
    const c = await asTeo(await useCredits())

    const { films } = await c.ok('browse_catalog', {
      include: { people: ['Helena Prado'] },
    })
    const { error } = await c.error('browse_catalog', {
      include: { composers: ['Bia Moura'] },
    })

    assert.ok(!idsOf(films).includes('tt9000202'))
    assert.match(error.message, /tmdb-person-902.*tmdb-person-903/)
  })

  test('takes a Veto and a Declarado', async () => {
    const c = await asTeo(await useCredits())
    for (const action of [
      { action: 'veto', text: 'nada dessa produtora', entity: NINE },
      { action: 'state', text: 'gosto dele', entity: NILO, reaction: 'like' },
    ])
      await c.ok('person', { person: 'teo', ...action })

    const view = await c.ok('person', { action: 'view', person: 'teo' })
    const { films } = await c.ok('recommend', {
      attendees: ['teo'],
      withPeople: [NILO],
    })

    assert.deepEqual(targetsOf(view.vetoes), [NINE])
    assert.deepEqual(targetsOf(view.stated), [NILO])
    assert.deepEqual(idsOf(films), ['tt9000103', 'tt9000201'])
  })

  test('is one with the entity it turns out to be', async () => {
    const tmdb = await useCredits()
    await tmdb.ok(personVeto({ person: 'teo', text: 'nunca', target: NILO }))
    await match(tmdb)
    const c = await asTeo(tmdb)

    const again = await c.ok('person', {
      person: 'teo',
      action: 'veto',
      text: 'de novo',
      entity: HELENA,
    })
    const { films } = await c.ok('recommend', { attendees: ['teo'], count: 50 })

    assert.equal(again.new, false)
    assert.ok(films.length > 10)
    assert.ok(!idsOf(films).some((id) => [...HELENAS, ...NILOS].includes(id)))
  })
})
