// @vitest-environment happy-dom
// The swipe in progress kept across a reload (#967).
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { draftKey, readDraft, writeDraft } from './vote-refill'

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
  expect(readDraft(key, ['a', 'b', 'c']).votes).toEqual(['yes', 'never'])
  writeDraft(key, [], [])
  expect(localStorage.getItem(key)).toBeNull()
  expect(readDraft(key, ['a'])).toEqual({ votes: [], rewatch: [] })
})

it('a draft it cannot read is none', () => {
  const none = { votes: [], rewatch: [] }
  localStorage.setItem('k', '{not json')
  expect(readDraft('k', ['a'])).toEqual(none)
  localStorage.setItem('k', '"a string"')
  expect(readDraft('k', ['a'])).toEqual(none)
  localStorage.setItem('k', JSON.stringify({ a: 'maybe' }))
  expect(readDraft('k', ['a'])).toEqual(none)
  localStorage.setItem(
    'k',
    JSON.stringify({ a: { vote: 'maybe', rewatch: 1 } }),
  )
  expect(readDraft('k', ['a'])).toEqual(none)
})

it('keeps the reveria next to the Vote, and on the card not yet answered', () => {
  const key = draftKey('s', 'iara', false)
  writeDraft(key, ['a', 'b', 'c'], ['yes', 'no'], new Set(['b', 'c', 'z']))
  expect(readDraft(key, ['a', 'b', 'c'])).toEqual({
    votes: ['yes', 'no'],
    rewatch: ['b', 'c'],
  })
  // A redo took 'b' out of the deck: its reveria goes with it.
  expect(readDraft(key, ['a', 'c'])).toEqual({
    votes: ['yes'],
    rewatch: ['c'],
  })
})

it('a reveria alone keeps the draft, and without it the draft goes', () => {
  const key = draftKey('s', 'iara', false)
  writeDraft(key, ['a'], [], new Set(['a']))
  expect(readDraft(key, ['a'])).toEqual({ votes: [], rewatch: ['a'] })
  writeDraft(key, ['a'], [], new Set())
  expect(localStorage.getItem(key)).toBeNull()
})

// Last: happy-dom keeps the spied setItem past restoreAllMocks.
it('a storage that refuses keeps nothing and breaks nothing', () => {
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error('full')
  })
  expect(() => writeDraft('k', ['a'], ['yes'])).not.toThrow()
  expect(readDraft('k', ['a']).votes).toEqual([])
})
