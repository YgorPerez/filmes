import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forgetLink, keepBetter, keepLink, resumeLink } from './kept-links.ts'
import { forgetLinks } from './forget-links.ts'

/** What a resume of the title whose last file was `fileId` starts from. */
const keptLink = (
  from: ReturnType<typeof storage>,
  key: string,
  now?: number,
  fileId = 'a',
) => resumeLink(from, key, { fileId }, true, undefined, now)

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
  // The last plays by itself only beside the Motor (#6014).
  const throughMotor = () => Promise.reject(new Error('not asked'))
  for (const own of [{ local: true }, { supplied: true }, { throughMotor }]) {
    keepLink(kept, 'film', link('a'))
    keepLink(kept, 'film', { ...link('b'), ...own })
    assert.equal(keptLink(kept, 'film', undefined, 'b'), undefined)
  }
})

void test('the server’s own path to a file is kept, but never to a Real-Debrid one', () => {
  const kept = storage()
  const proxy = '/api/video/token'
  const converted = {
    download: 'D1',
    oneLanguage: true,
    about: async () => undefined,
    ask: async () => undefined,
    leave: () => undefined,
  }
  keepLink(kept, 'film', { ...link('a'), proxy })
  assert.equal(keptLink(kept, 'film')?.proxy, proxy)
  keepLink(kept, 'film', { ...link('a'), proxy, converted })
  keepBetter(kept, 'film', { ...link('b'), proxy, converted })
  assert.equal(kept.getItem('finder:links')?.includes(proxy), false)
  assert.equal(keptLink(kept, 'film')?.proxied, true)
  keepLink(kept, 'film', { ...link('c'), converted })
  assert.equal(keptLink(kept, 'film', undefined, 'c')?.proxied, undefined)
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

void test('a resume starts from the better file learned meanwhile, unless she picked the last one or the rule is not hers', () => {
  const kept = storage()
  const better = { ...link('b'), selfSufficient: true }
  keepLink(kept, 'film', link('a'))
  keepBetter(kept, 'film', better)
  // The first one going on is no reason to forget it.
  keepLink(kept, 'film', link('a'))
  const resumed = (last: { fileId?: string; picked?: boolean }, alone = true) =>
    resumeLink(kept, 'film', last, alone)
  assert.equal(resumed({ fileId: 'a' })?.fileId, 'b')
  assert.equal(resumed({ fileId: 'a' })?.selfSufficient, true)
  assert.equal(resumed({ fileId: 'a', picked: true })?.fileId, 'a')
  assert.equal(resumed({ fileId: 'a' }, false)?.fileId, 'a')
  assert.equal(resumed({ fileId: 'c' }), undefined)
  // Another file that plays takes the place of both.
  keepLink(kept, 'film', link('c'))
  assert.equal(resumed({ fileId: 'c' })?.fileId, 'c')
})

void test('a file that plays by itself is kept as one, for the pages the rule is for', () => {
  const kept = storage()
  keepLink(kept, 'film', { ...link('a'), selfSufficient: true })
  const last = { fileId: 'a', picked: true }
  assert.equal(resumeLink(kept, 'film', last, true)?.selfSufficient, true)
  assert.equal(resumeLink(kept, 'film', last, false)?.selfSufficient, undefined)
  // The same file, learned to be one after it was kept: picked or not.
  keepLink(kept, 'film', link('a'))
  assert.equal(resumeLink(kept, 'film', last, true)?.selfSufficient, undefined)
  keepBetter(kept, 'film', { ...link('a'), selfSufficient: true })
  assert.equal(resumeLink(kept, 'film', last, true)?.selfSufficient, true)
})

void test('a file the check found, and this page has no link of, leaves the resume to the server (#3318)', () => {
  const kept = storage()
  const resumed = (picked?: boolean) =>
    resumeLink(kept, 'film', { fileId: 'a', picked }, true, 'found')?.fileId
  keepLink(kept, 'film', link('a'))
  assert.equal(resumed(), undefined)
  assert.equal(resumed(true), 'a')
  // A link that plays by itself needs no other.
  keepLink(kept, 'film', { ...link('a'), selfSufficient: true })
  assert.equal(resumed(), 'a')
})
