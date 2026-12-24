import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forgetLink, forgetLinks, keepLink, keptLink } from './kept-links.ts'

function storage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}
const link = (name: string) => ({
  url: `https://link.example/${name}`,
  fileId: name,
  next: 1,
  sources: [1, 2],
  sourceDetails: [
    { next: 1, fileId: name },
    { next: 2, fileId: 'other' },
  ],
})
const DAY = 24 * 3_600_000

void test('keeps a title’s link for a week, with only its own file’s details', () => {
  const kept = storage()
  keepLink(kept, 'film', link('a'), 0)
  assert.equal(keptLink(kept, 'film', 6 * DAY)?.url, 'https://link.example/a')
  assert.deepEqual(keptLink(kept, 'film', 0)?.sourceDetails, [
    { next: 1, fileId: 'a' },
  ])
  assert.equal(keptLink(kept, 'film', 7 * DAY), undefined)
  assert.equal(keptLink(kept, 'another', 0), undefined)
})

void test('keeps the 20 newest, and forgets one or all', () => {
  const kept = storage()
  const now = Date.now()
  for (let i = 0; i < 21; i++) keepLink(kept, 'f' + i, link('a'), now + i)
  assert.equal(keptLink(kept, 'f0'), undefined)
  assert.ok(keptLink(kept, 'f1'))
  forgetLink(kept, 'f1')
  assert.equal(keptLink(kept, 'f1'), undefined)
  assert.ok(keptLink(kept, 'f2'))
  forgetLinks(kept)
  assert.equal(kept.getItem('finder:links'), null)
})

void test('a torrent or a file of hers that plays replaces the kept link with none', () => {
  const kept = storage()
  for (const own of [{ local: true }, { supplied: true }]) {
    keepLink(kept, 'film', link('a'))
    keepLink(kept, 'film', { ...link('b'), ...own })
    assert.equal(keptLink(kept, 'film'), undefined)
  }
})

void test('a storage that throws or holds something else keeps nothing', () => {
  const broken = {
    getItem: () => '{"not":"a list"}',
    setItem: () => {
      throw new Error('full')
    },
    removeItem: () => undefined,
  }
  keepLink(broken, 'film', link('a'))
  assert.equal(keptLink(broken, 'film'), undefined)
})
