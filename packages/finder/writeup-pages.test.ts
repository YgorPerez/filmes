import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { TitleWriteupView } from './title-page.ts'
import { shownWriteups, withPage } from './writeup-pages.ts'

const of = (handle: string, hearts = 0): TitleWriteupView => ({
  id: handle,
  target: `seen:${handle}.tt9000101`,
  person: { handle, name: handle },
  watched: null,
  rating: null,
  rewatched: false,
  text: handle,
  spoiler: false,
  counts: { hearts, comments: 0 },
})
const names = (items: readonly TitleWriteupView[]) => items.map((i) => i.id)
const first = { total: 5, canReact: true, items: [of('ana'), of('beto')] }

void test('the first few, then the pages she asks for, none twice', () => {
  const few = shownWriteups(first)
  assert.deepEqual(names(few.items), ['ana', 'beto'])
  assert.deepEqual(
    [few.opened, few.hasMore, few.cursor],
    [false, true, undefined],
  )
  // The first page starts at the top again.
  const one = withPage(first, few.items, {
    items: [of('ana'), of('beto'), of('caio')],
    next: 'c',
  })
  const more = shownWriteups(first, one)
  assert.deepEqual(names(more.items), ['ana', 'beto', 'caio'])
  assert.deepEqual([more.opened, more.hasMore, more.cursor], [true, true, 'c'])
  const all = shownWriteups(
    first,
    withPage(first, more.items, { items: [of('dora')], next: null }),
  )
  assert.deepEqual(names(all.items), ['ana', 'beto', 'caio', 'dora'])
  assert.equal(all.hasMore, false)
})

void test('the page read again brings its counts, and starts over with one more', () => {
  const read = withPage(first, first.items, { items: [of('caio')], next: null })
  const again = { ...first, items: [of('ana', 2), of('beto')] }
  assert.deepEqual(
    shownWriteups(again, read).items.map((item) => item.counts.hearts),
    [2, 0, 0],
  )
  const grown = shownWriteups({ ...again, total: 6 }, read)
  assert.deepEqual([names(grown.items), grown.opened], [['ana', 'beto'], false])
})

void test('with as many as there are, nothing more to ask', () => {
  assert.equal(shownWriteups({ ...first, total: 2 }).hasMore, false)
})
