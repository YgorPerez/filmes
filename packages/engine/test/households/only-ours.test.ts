// Só o que temos from a Casa (#500): a Casa's default may turn it on
// (`only_ours: true` in `defaults:`), and a request that asks for it with
// no services of its own ("só o que temos", or the default) takes the
// Casa's Serviços.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  readHousehold,
  recommendSession,
  sessionRequestEditDraft,
  setHouseholdDefaults,
  setHouseholdServices,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'

const AS_BRUNO = { owner: 'bruno' }
const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
const NETFLIX = 8
const MAX = 1899

const withServices = (fixture: Fixture) =>
  fixture.ok(
    setHouseholdServices({
      household: 'casa-do-bruno',
      services: [NETFLIX, MAX],
    }),
    TMDB,
    AS_BRUNO,
  )

const open = (fixture: Fixture, request: Partial<RecommendSessionRequest>) =>
  fixture.ok(
    recommendSession({
      attendees: [],
      household: 'casa-do-bruno',
      count: 3,
      ...request,
    }),
    TMDB,
    AS_BRUNO,
  )

test('a Casa default turns Só o que temos on, kept as only_ours: true', async () => {
  const fixture = useFixture()
  await fixture.ok(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { noSad: true, onlyOurs: {} },
    }),
    undefined,
    AS_BRUNO,
  )

  expect(
    readFileSync(join(fixture.data, 'households', 'casa-do-bruno.md'), 'utf8'),
  ).toContain('defaults: {no_sad: true, only_ours: true}')
  expect(
    await fixture.ok(
      readHousehold({ household: 'casa-do-bruno' }),
      undefined,
      AS_BRUNO,
    ),
  ).toMatchObject({ defaults: { noSad: true, onlyOurs: {} } })
})

test("a Session from a Casa with the default takes the Casa's services", async () => {
  const fixture = useFixture()
  await withServices(fixture)
  await fixture.ok(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { onlyOurs: {} },
    }),
    undefined,
    AS_BRUNO,
  )

  const opened = await open(fixture, {})

  expect(opened.constraints['only_ours']).toMatchObject({
    services: [NETFLIX, MAX],
  })
})

test("asked with no services, even on a form the Casa filled, it takes the Casa's", async () => {
  const fixture = useFixture()
  await withServices(fixture)

  const filled = await open(fixture, {
    attendees: ['bruno'],
    householdFilled: true,
    onlyOurs: {},
  })
  expect(filled.constraints['only_ours']).toMatchObject({
    services: [NETFLIX, MAX],
  })

  // Services of its own win.
  const own = await open(fixture, { onlyOurs: { services: [MAX] } })
  expect(own.constraints['only_ours']).toMatchObject({ services: [MAX] })
})

test('a Casa with no services asks for nothing', async () => {
  const fixture = useFixture()

  const opened = await open(fixture, { onlyOurs: {} })

  expect(opened.constraints).not.toHaveProperty('only_ours')
})

test("the edit form's draft names the Session's Casa, for its services", async () => {
  const fixture = useFixture()
  const opened = await open(fixture, {})
  const plain = await fixture.ok(
    recommendSession({ attendees: ['bruno'], count: 3 }),
    TMDB,
    AS_BRUNO,
  )

  expect(
    await fixture.ok(sessionRequestEditDraft(opened.session.id)),
  ).toMatchObject({ household: 'casa-do-bruno' })
  expect(
    await fixture.ok(sessionRequestEditDraft(plain.session.id)),
  ).not.toHaveProperty('household')
})
