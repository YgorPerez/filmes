// @vitest-environment happy-dom
// The swipe in progress kept across a reload (#967).
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { draftKey, readDraft, writeDraft } from './vote-draft'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

it('keeps one draft per Sessão and Presente, Mudar votos apart', () => {
  expect(draftKey('s', 'iara', false)).not.toBe(draftKey('s', 'iara', true))
  expect(draftKey('s', 'iara', false)).not.toBe(draftKey('s', 'teo', false))
})

it('reads back the Votos kept, and nothing once they are gone', () => {
  const key = draftKey('s', 'iara', false)
  writeDraft(key, ['a', 'b'], ['yes', 'never'])
  expect(readDraft(key, ['a', 'b', 'c'])).toEqual(['yes', 'never'])
  writeDraft(key, [], [])
  expect(localStorage.getItem(key)).toBeNull()
  expect(readDraft(key, ['a'])).toEqual([])
})

it('a draft it cannot read is none', () => {
  localStorage.setItem('k', '{not json')
  expect(readDraft('k', ['a'])).toEqual([])
  localStorage.setItem('k', '"a string"')
  expect(readDraft('k', ['a'])).toEqual([])
  localStorage.setItem('k', JSON.stringify({ a: 'maybe' }))
  expect(readDraft('k', ['a'])).toEqual([])
})

it('a storage that refuses keeps nothing and breaks nothing', () => {
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error('full')
  })
  expect(() => writeDraft('k', ['a'], ['yes'])).not.toThrow()
  expect(readDraft('k', ['a'])).toEqual([])
})
