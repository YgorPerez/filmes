import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  extended,
  filteredOver,
  opened,
  refreshed,
  type FacetAnswer,
} from './facet-titles.ts'

// The titles of the page of a country, as they come (#3818).

const answer = (
  ids: readonly string[],
  next: string | null = null,
  seen = 0,
): FacetAnswer => ({
  page: {
    kind: 'country',
    id: 'Q17',
    name: 'Japão',
    total: 9,
    shows: 0,
    seen,
  },
  films: ids.map((id) => ({ id, title: id })),
  groups: [],
  total: 9,
  next,
})
const ids = ({ films }: { films: readonly { id: string }[] }) =>
  films.map(({ id }) => id).join('')

void test('the next titles go under the ones she has, each once', () => {
  const first = opened(answer(['a', 'b'], 'after-b'))
  const { page: _, ...more } = answer(['b', 'c'])
  const all = extended(first, more)
  assert.equal(ids(all), 'abc')
  assert.equal(all.next, null)
  assert.equal(all.first.page?.name, 'Japão')
})

void test('read again in the same order, it takes the new marks and keeps the rest', () => {
  const { page: _, ...more } = answer(['c'], 'after-c')
  const titles = extended(opened(answer(['a', 'b'], 'after-b')), more)
  const now = refreshed(titles, {
    ...answer(['a', 'b'], 'after-b', 1),
    films: [
      { id: 'a', title: 'a', seen: 'seen' },
      { id: 'b', title: 'b' },
    ],
  })
  assert.equal(ids(now), 'abc')
  assert.equal(now.films[0]?.seen, 'seen')
  assert.equal(now.next, 'after-c')
  assert.equal(now.first.page?.seen, 1)
  assert.equal(now.offered, undefined)
})

void test('read again in another order, only the counts change until she asks', () => {
  const now = refreshed(
    opened(answer(['a', 'b'])),
    answer(['z', 'a', 'b'], null, 2),
  )
  assert.equal(ids(now), 'ab')
  assert.equal(now.first.page?.seen, 2)
  assert.equal(ids(opened(now.offered!)), 'zab')
})

void test('Filtros opens over a filter that failed, with no count of it', () => {
  const last = answer(['a'])
  const now = answer(['b'])
  const over = { last, failed: false }
  assert.equal(filteredOver({ ...over, titles: opened(now) }), now)
  assert.equal(filteredOver({ ...over, titles: undefined }), undefined)
  const failed = filteredOver({ ...over, titles: undefined, failed: true })
  assert.deepEqual(failed, { ...last, total: null })
  const never = { titles: undefined, last: undefined, failed: true }
  assert.equal(filteredOver(never), undefined)
})

void test('an answer with no header is of a site from before the page', () => {
  const { page: _, ...explore } = answer(['a'])
  assert.throws(() => opened(explore))
})
