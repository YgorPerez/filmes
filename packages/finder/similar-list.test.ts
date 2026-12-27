import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { opened } from './facet-titles.ts'
import { similarGroups } from './filter-facets.ts'
import { similarOn, similarSearch, withinOf } from './similar-list.ts'

// The Parecidos of a title past its first ones (#3841), as both apps ask for them.

void test('the list is of a title by its IMDb id, beside the pages of #3817', () => {
  assert.deepEqual(withinOf({ kind: 'similar', id: 'tt9000101' }), {
    kind: 'similar',
    id: 'tt9000101',
  })
  assert.deepEqual(withinOf({ kind: 'country', id: 'Q155' }), {
    kind: 'country',
    id: 'Q155',
  })
  for (const id of ['Q155', 'tt1', "tt9000101'", 9000101, undefined])
    assert.equal(withinOf({ kind: 'similar', id }), undefined)
  assert.equal(withinOf(undefined), undefined)
})

void test("its filters are Explorar's, without the ones every title there has alike", () => {
  assert.deepEqual(
    similarSearch({
      genero: 'Drama',
      visto: 'nao',
      ordem: 'ano',
      tipo: 'serie',
      q: 'mar',
      outro: 'x',
    }),
    { genero: 'Drama', visto: 'nao' },
  )
  assert.deepEqual(
    similarGroups([{ key: 'ordem' }, { key: 'tipo' }, { key: 'genero' }]),
    [{ key: 'genero' }],
  )
})

void test('the filters stay with the title they are over', () => {
  const similar = { film: 'tt9000101', filters: { visto: 'nao' } }
  assert.equal(similarOn({ film: { id: 'tt9000101' }, similar }), similar)
  assert.equal(similarOn({ film: { id: 'tt9000301' }, similar }), undefined)
  assert.equal(similarOn({ similar }), undefined)
})

void test('a site from before the list, which answers with Explorar, is refused', () => {
  const films = [{ id: 'tt9000301', title: 'Cais' }]
  const answer = { films, groups: [], total: 1, next: null }
  assert.deepEqual(opened(answer, false).films, films)
  const chrome = {
    kinds: [],
    shelves: [],
    quick: [],
    active: [],
    sort: { key: 'votos', label: 'Mais votados', choices: [] },
  }
  assert.throws(() => opened({ ...answer, chrome } as never, false))
})
