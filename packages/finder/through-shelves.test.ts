import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ShelfData } from './client.ts'
import { throughShelves } from './through-shelves.ts'

const shelf = (title: string): ShelfData => ({ title, films: [] })
const shelves = (person: string, more: object = {}) => ({
  kind: 'shelf' as const,
  chooser: { person },
  shelf: shelf('before'),
  ...more,
})
const change = () => shelf('after')

void test('a title opened from Para ver changes the shelves it goes back to', () => {
  const you = { kind: 'menu', back: shelves('ana') }
  const toWatch = { kind: 'toWatch', back: shelves('ana'), menu: you }
  const screen = shelves('ana', { from: toWatch })
  const next = throughShelves(screen, 'ana', change) as typeof screen & {
    from: typeof toWatch
  }
  assert.deepEqual(
    [next.shelf, next.from.back.shelf, next.from.menu.back.shelf].map(
      ({ title }) => title,
    ),
    ['after', 'after', 'after'],
  )
  assert.equal(next.from.kind, 'toWatch')
})

void test("another profile's shelves, and a page with none, are the same ones", () => {
  for (const screen of [
    { kind: 'sessions', back: shelves('bia') },
    { kind: 'login', back: undefined },
  ])
    assert.equal(throughShelves(screen, 'ana', change), screen)
})
