import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fichaParts, fichaPeople } from './ficha.ts'
import type { FichaRow } from './title-page.ts'

const person = (id: string | undefined, name: string, photo?: string) => ({
  ...(id && { id }),
  name,
  ...(photo && { photo }),
})

void test('a person of two roles is one portrait, with both', () => {
  const { few, more } = fichaPeople([
    { label: 'Direção', people: [person('Q1', 'Helena Prates', '/h.jpg')] },
    {
      label: 'Roteiro',
      people: [person('Q2', 'Caio Vilela'), person('Q1', 'Helena Prates')],
    },
  ])

  assert.deepEqual(
    few.map(({ name, roles, photo }) => ({ name, roles, photo })),
    [
      {
        name: 'Helena Prates',
        roles: ['Direção', 'Roteiro'],
        photo: '/h.jpg',
      },
      { name: 'Caio Vilela', roles: ['Roteiro'], photo: undefined },
    ],
  )
  assert.deepEqual(more, [])
})

void test('two people of one name with no page are two', () => {
  const { few } = fichaPeople([
    { label: 'Direção', people: [person(undefined, 'Ana Luz')] },
    { label: 'Música', people: [person(undefined, 'Ana Luz')] },
  ])

  assert.equal(few.length, 2)
  assert.notEqual(few[0]!.key, few[1]!.key)
})

void test('each role shows three, and the rest waits', () => {
  const many = (from: number, count: number) =>
    Array.from({ length: count }, (_, n) =>
      person(`Q${from + n}`, `P${from + n}`),
    )
  const { few, more } = fichaPeople([
    { label: 'Direção', people: many(1, 5) },
    // The fifth director is the first writer: she is not left waiting.
    { label: 'Roteiro', people: many(5, 2) },
  ])

  assert.deepEqual(
    few.map(({ name }) => name),
    ['P1', 'P2', 'P3', 'P5', 'P6'],
  )
  assert.deepEqual(few[3]!.roles, ['Direção', 'Roteiro'])
  assert.deepEqual(
    more.map(({ name }) => name),
    ['P4'],
  )
})

void test('the pictures of the Ficha leave its list, and a server from before them keeps it whole', () => {
  const runtime: FichaRow = { label: 'Duração', value: '1h44' }
  const director: FichaRow = {
    label: 'Direção',
    value: 'Helena Prates',
    credits: [{ id: 'Q1', name: 'Helena Prates' }],
  }
  const country: FichaRow = {
    label: 'País',
    value: 'Brasil',
    links: [{ name: 'Brasil', code: 'BR' }],
  }

  const parts = fichaParts([
    runtime,
    { ...country, look: 'countries' },
    { ...director, look: 'faces' },
  ])
  assert.deepEqual(parts.list, [runtime])
  assert.equal(parts.countries?.label, 'País')
  assert.equal(parts.studios, undefined)
  assert.equal(parts.people.few[0]!.name, 'Helena Prates')

  const before = fichaParts([runtime, country, director])
  assert.deepEqual(before.list, [runtime, country, director])
  assert.deepEqual(before.people.few, [])
})
