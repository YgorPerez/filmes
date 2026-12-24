import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kindsHeld } from '@filmes/engine/title-word'
import { kindRow, kindStateOf, ofKinds } from './kind-choices.ts'

// The kinds over a list of titles (#3189): the Diário, a List, a name.
const film = { id: 'film', kind: 'film' as const }
const show = { id: 'show', kind: 'show' as const }
const animeFilm = { id: 'anime-film', kind: 'film' as const, anime: true }
const animeShow = { id: 'anime-show', kind: 'show' as const, anime: true }
const all = [film, show, animeFilm, animeShow]
const ids = (source: Record<string, string>) =>
  ofKinds(all, source).map(({ id }) => id)

await test('the kinds add up, and an excluded one goes', () => {
  assert.deepEqual(ids({}), ['film', 'show', 'anime-film', 'anime-show'])
  assert.deepEqual(ids({ tipo: 'anime' }), ['anime-film', 'anime-show'])
  assert.deepEqual(ids({ tipo: 'filme,anime' }), [
    'film',
    'anime-film',
    'anime-show',
  ])
  assert.deepEqual(ids({ tipo: 'serie', 'sem-tipo': 'anime' }), ['show'])
})

await test('a list offers the kinds it has, and none when no kind cuts it', () => {
  const offered = (titles: Parameters<typeof kindsHeld>[0]) =>
    kindRow({}, kindsHeld(titles)).map(({ label }) => label)

  assert.deepEqual(offered(all), ['Filmes', 'Séries', 'Anime'])
  assert.deepEqual(offered([film, show]), ['Filmes', 'Séries'])
  assert.deepEqual(offered([film, animeFilm]), ['Filmes', 'Anime'])
  assert.deepEqual(offered([film]), [])
  assert.deepEqual(offered([animeShow]), [])
  assert.deepEqual(offered([]), [])
})

await test('a tap includes, the next excludes, the third takes it off', () => {
  const tap = (source: Record<string, string>) =>
    kindRow(kindStateOf(source), ['film', 'anime']).find(
      ({ key }) => key === 'anime',
    )?.next

  assert.deepEqual(tap({}), { tipo: 'anime' })
  assert.deepEqual(tap({ tipo: 'anime' }), { 'sem-tipo': 'anime' })
  assert.deepEqual(tap({ 'sem-tipo': 'anime' }), {})
})

await test('a kind that is on stays, to be taken off', () => {
  const row = kindRow(kindStateOf({ tipo: 'anime' }), [])
  assert.deepEqual(
    row.map(({ key, state }) => [key, state]),
    [['anime', 'include']],
  )
})
