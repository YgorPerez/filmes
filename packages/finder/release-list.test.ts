import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  exploreBody,
  placeOf,
  releaseSections,
  sectionsOf,
} from './release-list.ts'

const TODAY = '2026-11-20'
const items = ['2026-11-01', TODAY, '2026-11-21'].map((date) => ({ date }))
const said = (search: Parameters<typeof releaseSections>[2]) =>
  releaseSections(items, TODAY, search).map((s) => [s.key, s.title, s.count])

void test('the Lançamentos are what opened and what is coming, counted by kind (#4086)', () => {
  assert.deepEqual(said({}), [
    ['now', 'Já estreou', '2 títulos'],
    ['coming', 'Chegando', '1 título'],
  ])
  assert.deepEqual(said({ tipo: 'serie' }), [
    ['now', 'Já estreou', '2 séries'],
    ['coming', 'Chegando', '1 série'],
  ])
  const films = [
    ['cinema', 'Nos cinemas', '2 filmes'],
    ['coming', 'Chegando', '1 filme'],
  ]
  assert.deepEqual(said({ tipo: 'filme' }), films)
  assert.deepEqual(said({ onde: 'cinema' }), films)
  const [now] = releaseSections([], TODAY, {})
  assert.equal(now.count, undefined)
  assert.equal(now.empty, 'Nada estreou nas últimas semanas.')
})

void test('each section takes its titles from the list the server sent (#4086)', () => {
  const section = { title: '', empty: '' }
  const sent = [
    { ...section, key: 'now', films: 2 },
    { ...section, key: 'coming', films: 1 },
  ] as const
  assert.deepEqual(
    sectionsOf(['a', 'b', 'c'], sent).map((s) => s.films),
    [['a', 'b'], ['c']],
  )
  assert.deepEqual(sectionsOf(['a']), [])
})

void test('a cover says where the title opens, or which season (#4086)', () => {
  assert.equal(placeOf({ kind: 'film', where: 'cinema' }), 'Cinema')
  assert.equal(placeOf({ kind: 'show', where: { name: 'Netflix' } }), 'Netflix')
  assert.equal(placeOf({ kind: 'show', where: null }), 'Série')
  assert.equal(
    placeOf({ kind: 'season', season: 3, where: { name: 'Netflix' } }),
    'Temporada 3',
  )
})

void test('only the Lançamentos ask for the shows (#4086)', () => {
  const asked = { destaque: 'lancamentos', tipo: 'serie' }
  assert.deepEqual(exploreBody('ana', asked), {
    person: 'ana',
    filters: asked,
    shows: true,
  })
  assert.deepEqual(exploreBody('ana', { tipo: 'serie' }), {
    person: 'ana',
    filters: { tipo: 'serie' },
  })
})
