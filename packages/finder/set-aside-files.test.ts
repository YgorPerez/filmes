import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forgetFiles, forgetLinks } from './forget-links.ts'
import { setAside, setAsideFor, otherLength } from './set-aside-files.ts'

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

void test('keeps the 300 newest, a file found again among them', () => {
  const kept = storage()
  for (let n = 0; n < 300; n++) setAside(kept, id(n), ['de'])
  setAside(kept, id(0), ['de'])
  setAside(kept, id(300), ['de'])
  const files = setAsideFor(kept, 'de-AT')
  assert.equal(files.size, 300)
  assert.ok(files.has(id(0)))
  assert.ok(!files.has(id(1)))
  assert.equal(setAsideFor(kept, 'en').size, 0)
})

void test('stays when the profile changes, and goes on signing out', async () => {
  const kept = storage()
  setAside(kept, id(1), ['de'])
  forgetLinks(kept)
  assert.equal(setAsideFor(kept, 'de').size, 1)
  await forgetFiles(kept)
  assert.equal(setAsideFor(kept, 'de').size, 0)
})

void test('knows a video that is not the film, as the app does', () => {
  assert.equal(otherLength('1h40', 60), true)
  assert.equal(otherLength('1h40', 5400), false)
  assert.equal(otherLength('45min', 2700), false)
  assert.equal(otherLength('45min', 6000), true)
  assert.equal(otherLength(undefined, 60), false)
  assert.equal(otherLength('1h40', undefined), false)
})
