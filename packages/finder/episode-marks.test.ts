import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  episodeCounts,
  episodeDetails,
  confirmEpisodes,
  saveEpisodes,
  episodeMark,
  episodeOffer,
} from './episode-marks.ts'

void test('details omit unknown credits and identify an English synopsis', () => {
  const episode = {
    synopsis: 'The storm.',
    synopsisLanguage: 'en' as const,
    guests: ['Ana', 'Eva'],
    imdbRating: 8.2,
  }
  assert.deepEqual(episodeDetails(episode), {
    rating: 'IMDb 8,2',
    synopsis: 'Em inglês · The storm.',
    credits: ['Participações · Ana, Eva'],
  })
  assert.deepEqual(episodeDetails({}), {
    rating: undefined,
    synopsis: undefined,
    credits: [],
  })
})

void test('batch confirmation counts only additions across seasons', () => {
  const seasons = [
    { episodes: [{ episode: 'a' }, { episode: 'b' }] },
    { episodes: [{ episode: 'c' }] },
  ]
  const counts = episodeCounts(seasons, new Set(['a']))
  assert.deepEqual(
    [...counts],
    [
      ['b', 1],
      ['c', 2],
    ],
  )
  assert.equal(
    confirmEpisodes('Ana', counts.get('c')!),
    'Marcar 2 episódios como vistos por Ana?',
  )
})

void test('a failed write retains its request and a failed refresh retains the receipt', async () => {
  const action = { episode: 'c', requestId: 'r' }
  let writes = 0
  let reads = 0
  const write = async () => {
    if (++writes === 1) throw new Error('response lost')
    return 'added-b-c'
  }
  const refresh = async () => {
    if (++reads === 1) throw new Error('offline')
  }
  const first = await saveEpisodes(action, write, refresh)
  assert.equal(first.failed, 'write')
  assert.equal(reads, 0)
  const retry = await saveEpisodes(first.action, write, refresh)
  assert.equal(retry.failed, 'refresh')
  assert.deepEqual(retry.receipt, { token: 'added-b-c', episode: 'c' })
  await refresh()
  assert.equal(writes, 2)
  assert.equal(reads, 2)
})

void test('an episode with one action is no menu (#2977)', () => {
  const none = { more: false, mark: false, cut: false }
  assert.equal(episodeOffer(none), undefined)
  assert.equal(episodeOffer({ ...none, mark: true }), 'mark')
  assert.equal(episodeOffer({ ...none, cut: true }), 'synopsis')
  assert.equal(episodeOffer({ ...none, mark: true, cut: true }), 'menu')
  assert.equal(episodeOffer({ ...none, more: true }), 'menu')
})

void test('Vi até aqui turns into its undo and back, and says how it goes (#2918)', () => {
  const watched = ['a', 'b']
  const at = (episode: string, now = {}) =>
    episodeMark(episode, { watched, ...now })
  assert.equal(at('c'), 'mark')
  assert.equal(at('b'), undefined)
  // Marked up to b: only b takes it back.
  assert.equal(at('b', { undo: 'b' }), 'undo')
  assert.equal(at('a', { undo: 'b' }), undefined)
  // While it saves, the pressed one says so, seen by now or not.
  assert.equal(at('b', { pressed: 'b', step: 'saving' }), 'saving')
  assert.equal(at('c', { pressed: 'b', step: 'saving' }), undefined)
  // No answer: only the one she pressed tries again.
  assert.equal(at('c', { pressed: 'c', step: 'retry' }), 'retry')
  assert.equal(at('d', { pressed: 'c', step: 'retry' }), undefined)
  assert.equal(at('b', { pressed: 'b', undo: 'b', step: 'refresh' }), 'refresh')
  // Once it is over, what she pressed last says nothing.
  assert.equal(at('b', { pressed: 'b', undo: 'b' }), 'undo')
})
