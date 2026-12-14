// The Casa pages (#487) at their edges, over a stand-in for the engine: a
// member or a creator whose file is gone, an engine that does not answer,
// and a query the page does not know. Met while adding the Coleção (#656).
import type { HouseholdJson, Outcome } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { householdSearch } from '#/content/household-form'
import { HOUSEHOLDS } from '#/ui/household-settings'
import { householdPage, householdsList, type Households } from './households'
import type { Owner } from './owners'

const BRUNO: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const ok = <A>(output: A): Outcome<A> => ({ exitCode: 0, output })
const broken = {
  exitCode: 1,
  output: { error: { code: 'missing_database', message: 'sem banco' } },
} as const

const GONE: HouseholdJson = {
  household: 'casa-antiga',
  name: 'Casa Antiga',
  members: ['bruno', 'quem-saiu'],
  createdBy: 'quem-criou',
  createdOn: '2026-11-01',
  defaults: {},
  services: [],
}

const port = (over: Partial<Households>): Households => ({
  people: () =>
    Promise.resolve(ok([{ person: 'bruno', name: 'Bruno', owner: true }])),
  pickable: () =>
    Promise.resolve(ok([{ person: 'bruno', name: 'Bruno', owner: true }])),
  services: () =>
    Promise.resolve(ok({ services: [], attributions: [], warnings: [] })),
  list: () => Promise.resolve(ok([GONE])),
  read: () => Promise.resolve(ok(GONE)),
  create: () => Promise.resolve(ok('x')),
  act: () => Promise.resolve(ok(null)),
  history: (household) =>
    Promise.resolve(
      ok({ household, sessions: [], satisfaction: [], reviewYears: [] }),
    ),
  ...over,
})

test('a member or creator with no file keeps the slug', async () => {
  const page = await householdPage('casa-antiga', port({}), BRUNO)
  expect(page).toMatchObject({
    createdBy: 'quem-criou',
    members: [
      { person: 'bruno', name: 'Bruno', owner: true },
      { person: 'quem-saiu', name: 'quem-saiu', owner: false },
    ],
  })
})

test('an engine that does not answer leaves the pages null', async () => {
  const down = () => Promise.resolve(broken)
  expect(await householdsList(port({ list: down }), BRUNO)).toBeNull()
  expect(await householdsList(port({ people: down }), BRUNO)).toBeNull()
  expect(
    await householdPage('casa-antiga', port({ people: down }), BRUNO),
  ).toBeNull()
  expect(
    await householdPage('casa-antiga', port({ read: down }), BRUNO),
  ).toBeNull()
})

test('the page keeps only a notice or refusal it knows', () => {
  expect(householdSearch({ feito: 'x', erro: 'y' })).toEqual({
    feito: undefined,
    erro: undefined,
  })
})

test('says one person in the singular', () => {
  expect(HOUSEHOLDS.page.meta(1, 'Bruno', '1 nov')).toContain('1 pessoa ')
})
