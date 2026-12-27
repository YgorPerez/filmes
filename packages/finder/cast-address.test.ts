import assert from 'node:assert/strict'
import { test } from 'node:test'
import { castPath, castTitle } from './cast-address.ts'

const search = (path: string) =>
  Object.fromEntries(new URL(path, 'https://finder.example').searchParams)

void test('the address says the film and the point, in seconds, and nothing else (#4030)', () => {
  const path = castPath({ film: 'tt9000101', position: 1_325_900 })
  assert.equal(path, '/transmitir?titulo=tt9000101&ponto=1325')
  assert.deepEqual(castTitle(search(path)), {
    film: 'tt9000101',
    position: 1_325_000,
  })
})

void test('an episode goes with its numbers, by the series', () => {
  const path = castPath({
    film: 'tt9000700',
    episodeId: 'tt9000712',
    season: 1,
    episode: 2,
    position: 0,
  })
  assert.equal(
    path,
    '/transmitir?titulo=tt9000700&episodio=tt9000712&temporada=1&numero=2&ponto=0',
  )
  assert.deepEqual(castTitle(search(path)), {
    film: 'tt9000700',
    episodeId: 'tt9000712',
    season: 1,
    episode: 2,
    position: 0,
  })
})

void test('the page reads numbers as the router gives them, and goes without a point it cannot read', () => {
  assert.deepEqual(castTitle({ titulo: 'tt9000101', ponto: 20 }), {
    film: 'tt9000101',
    position: 20_000,
  })
  for (const ponto of [-1, 'x', 1.5, 9_999_999, undefined])
    assert.deepEqual(castTitle({ titulo: 'tt9000101', ponto }), {
      film: 'tt9000101',
    })
})

void test('an address with no title, or half an episode, is of nothing', () => {
  for (const search of [
    {},
    { titulo: '//bad' },
    { titulo: 'tt9000700', episodio: 'tt9000712' },
    { titulo: 'tt9000700', temporada: 1, numero: 2 },
    { titulo: 'tt9000700', episodio: 'x', temporada: 1, numero: 2 },
  ])
    assert.equal(castTitle(search), undefined)
})
