import { expect, test } from 'vite-plus/test'
import { listCreate, listEdit, listsOf } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { signUp } from '../data/accounts.ts'

test('a replay after rename returns the original Lista, even alongside an unrelated Lista with the original title', async () => {
  const fixture = useFixture()
  const { as } = await signUp(fixture, 'ana', 'Ana')
  const input = { title: 'Na viagem', operationKey: 'a'.repeat(64) }
  const create = () => fixture.ok(listCreate(input), {}, as)
  const original = await create()
  const other = await fixture.ok(listCreate({ title: input.title }), {}, as)
  expect(other.id).not.toBe(original.id)
  const renamed = await fixture.ok(
    listEdit({ id: original.id, title: 'No verão' }),
    {},
    as,
  )
  expect(await create()).toEqual(renamed)
  expect(await create()).toEqual(renamed)
  const all = await fixture.ok(
    listsOf({ handle: 'ana', viewer: 'ana' }),
    {},
    as,
  )
  expect(all.lists).toHaveLength(2)
})

test('a short ID collision or a different owner cannot claim the created Lista', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const input = { title: 'Só minha', operationKey: 'a'.repeat(64) }
  const original = await fixture.ok(listCreate(input), {}, ana.as)
  const collision = {
    title: 'Outra',
    operationKey: 'a'.repeat(10) + 'b'.repeat(54),
  }
  expect(
    (await fixture.run(listCreate(collision), {}, ana.as)).exitCode,
  ).not.toBe(0)
  expect((await fixture.run(listCreate(input), {}, beto.as)).exitCode).not.toBe(
    0,
  )
  expect(await fixture.ok(listCreate(input), {}, ana.as)).toEqual(original)
})

test.each([
  ['digits alone', '7555127170'],
  ['an exponent in range', '1234567e12'],
  ['an exponent out of range', '12e4567890'],
  ['a zero with an exponent', '0e12345678'],
])(
  'a Lista whose key starts with %s has an id no address reads as a number',
  async (_, start) => {
    const fixture = useFixture()
    const { as } = await signUp(fixture, 'ana', 'Ana')
    const input = { title: 'Faróis', operationKey: start.padEnd(64, 'a') }
    const list = await fixture.ok(listCreate(input), {}, as)
    expect(list.id).toMatch(/^[0-9a-f]{10}$/)
    expect(Number(list.id)).toBeNaN()
    expect(await fixture.ok(listCreate(input), {}, as)).toEqual(list)
  },
)
