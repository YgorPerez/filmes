import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { isNameId, nameBody, orderChips, roleChips } from './name-page.ts'

const ROLES = [
  { key: 'direcao', label: 'Direção' },
  { key: 'roteiro', label: 'Roteiro' },
  { key: 'elenco', label: 'Elenco' },
]

const presses = (filters: Parameters<typeof roleChips>[1]) =>
  Object.fromEntries(
    roleChips(ROLES, filters).map(({ key, on, next }) => [key, { on, next }]),
  )

await test('a role joins the others in the page order, and the last one out leaves no filter', () => {
  assert.deepEqual(presses({ papel: 'roteiro', ordem: 'votos' }), {
    direcao: { on: false, next: { ordem: 'votos', papel: 'direcao,roteiro' } },
    roteiro: { on: true, next: { ordem: 'votos' } },
    elenco: { on: false, next: { ordem: 'votos', papel: 'roteiro,elenco' } },
  })
})

await test('one role alone is no filter', () => {
  assert.deepEqual(roleChips(ROLES.slice(0, 1), {}), [])
})

await test('the page opens by year, which its address does not say', () => {
  const by = (filters: Parameters<typeof orderChips>[0]) =>
    orderChips(filters).map(({ key, on, next }) => ({ key, on, next }))
  assert.deepEqual(by({ papel: 'elenco' }), [
    { key: 'ano', on: true, next: { papel: 'elenco' } },
    { key: 'votos', on: false, next: { papel: 'elenco', ordem: 'votos' } },
  ])
  assert.deepEqual(
    by({ ordem: 'votos' }).map(({ on }) => on),
    [false, true],
  )
})

await test("a person's id is the Catálogo's or TMDB's", () => {
  for (const id of ['Q9000001', 'tmdb-person-77002'])
    assert.equal(isNameId(id), true, id)
  for (const id of ['tt9000101', 'Q', 'Q1/../x', 'tmdb-company-1', 7, null])
    assert.equal(isNameId(id), false, String(id))
})

await test('the read names only what changes the page', () => {
  const alone = { person: 'ana', name: 'Q1', attendees: ['ana'], filters: {} }
  assert.deepEqual(nameBody(alone), { person: 'ana', part: 'name', name: 'Q1' })
  assert.deepEqual(
    nameBody({
      ...alone,
      attendees: ['ana', 'bia'],
      filters: { papel: 'elenco' },
    }),
    {
      person: 'ana',
      part: 'name',
      name: 'Q1',
      attendees: ['ana', 'bia'],
      filters: { papel: 'elenco' },
    },
  )
})
