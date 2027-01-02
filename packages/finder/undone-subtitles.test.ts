import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forgetFiles } from './forget-links.ts'
import { keepUndone, undoneIn, undoneKey } from './undone-subtitles.ts'

function storage() {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    key: (n: number) => [...values.keys()][n] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}
const id = (n: number) => n.toString(16).padStart(64, '0')
const DAY = 24 * 3_600_000

void test('an undone subtitle stays so in its file for 7 days, or until it is asked for', () => {
  const kept = storage()
  keepUndone(kept, id(1), 'a', true, 0)
  keepUndone(kept, id(1), 'b', true, 0)
  assert.deepEqual([...undoneIn(kept, id(1), 6 * DAY)], ['a', 'b'])
  assert.equal(undoneIn(kept, id(2), 0).size, 0)
  assert.equal(undoneIn(kept, id(1), 7 * DAY).size, 0)
  keepUndone(kept, id(1), 'a', false, DAY)
  assert.deepEqual([...undoneIn(kept, id(1), DAY)], ['b'])
})

void test('is known by where it was found, whatever its time, or by its track', () => {
  const url = '/api/legendas/aa.vtt'
  assert.equal(undoneKey({ url }), 'aa')
  assert.equal(undoneKey({ url: '/api/legendas/ff.vtt', raw: url }), 'aa')
  assert.equal(undoneKey(undefined, 'track:1: a'), 'track:track%3A1%3A%20a')
})

void test('keeps the 300 newest, and none after signing out', async () => {
  const kept = storage()
  for (let n = 0; n < 301; n++) keepUndone(kept, id(n), 'a', true, n)
  assert.equal(undoneIn(kept, id(0), 301).size, 0)
  assert.equal(undoneIn(kept, id(1), 301).size, 1)
  await forgetFiles(kept)
  assert.equal(undoneIn(kept, id(1), 301).size, 0)
})

void test('a file nobody can name, or a browser with no storage, keeps none', () => {
  const kept = storage()
  keepUndone(kept, undefined, 'a', true)
  assert.equal(undoneIn(kept, undefined).size, 0)
  keepUndone(undefined, id(1), 'a', true)
  assert.equal(undoneIn(undefined, id(1)).size, 0)
})
