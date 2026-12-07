// Com fulano in the Session (#649): the version stores the people, a redo
// inherits them, other people replace them and the whole list (like a new
// Parecido, #68), and the Restrição never relaxes: the Falta names them.

import { expect, test } from 'vite-plus/test'
import {
  billboard,
  recommendSession,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const HELENA_PRADO = 'Q9000001'
const RITA_LOBO = 'Q9001902'
const HELENA_FILMS = new Set([
  'tt9000101',
  'tt9000102',
  'tt9000103',
  'tt9000104',
  'tt9000105',
])

const recommend = (fixture: Fixture, request: RecommendSessionRequest) =>
  fixture.ok(recommendSession(request))

const ids = (out: { films: ReadonlyArray<{ id: string }> }) =>
  out.films.map((film) => film.id)

test('a redo without withPeople keeps the people of the version', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 3,
    withPeople: [HELENA_PRADO],
  })

  const second = await recommend(fixture, {
    attendees: ['dono'],
    count: 3,
    session: first.session.id,
    swap: [ids(first)[0]!],
  })

  expect(second.constraints['with_person']).toMatchObject({
    people: [HELENA_PRADO],
  })
  for (const id of ids(second)) expect(HELENA_FILMS.has(id)).toBe(true)
})

test('other people replace the list and ignore keep, with a warning', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 3,
    withPeople: [HELENA_PRADO],
    // Bruno's seen films count too, and the redo inherits it (#996).
    unseen: false,
  })

  const second = await recommend(fixture, {
    attendees: ['dono'],
    count: 3,
    session: first.session.id,
    withPeople: [RITA_LOBO],
    keep: [ids(first)[0]!],
  })

  expect(new Set(ids(second))).toEqual(
    new Set(['tt9000201', 'tt9001902', 'tt9003501']),
  )
  expect(second.kept).toEqual([])
  // As with a new Parecido, the warning names the Restrição before it
  // read the names.
  expect(second.warnings).toContain(
    `--manter ${ids(first)[0]}: ignorado, com ${RITA_LOBO} troca a lista inteira`,
  )
})

test('noWithPeople drops the filter on a redo', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 10,
    withPeople: [RITA_LOBO],
  })

  const second = await recommend(fixture, {
    attendees: ['dono'],
    count: 10,
    session: first.session.id,
    noWithPeople: true,
  })

  expect(second.constraints['with_person']).toBeUndefined()
  expect(second.films).toHaveLength(10)
})

test('it never relaxes: the Falta and the Cartaz name the people', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    count: 10,
    withPeople: [RITA_LOBO],
    // Bruno's seen films count too (#996).
    unseen: false,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  expect(out.films).toHaveLength(3)
  expect(out.shortfall).toEqual({
    asked: 10,
    found: 3,
    similar: [],
    relaxed: [],
    people: ['Rita Lobo'],
  })
  expect(cartaz.billboard.shortfall).toBe(
    'Só vieram 3 filmes com Rita Lobo, dos 10 pedidos.',
  )
  expect(cartaz.billboard.request.parts).toContain('com Rita Lobo')
})
