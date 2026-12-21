import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  episodeCounts,
  confirmEpisodes,
  saveEpisodes,
} from './episode-marks.ts'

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
