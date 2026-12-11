// Each não saved at once and the refill when her deck ends (#1586): the
// rules, as plain data.
import { describe, expect, test } from 'vite-plus/test'
import {
  BATCH_SIZE,
  afterDeck,
  afterUndo,
  batchOf,
  noChanges,
} from './vote-refill'

const films = (...ids: string[]) => ids.map((id) => ({ id }))

describe('afterDeck (#1586)', () => {
  test('a sim sends; no sim brings a batch, and a batch with none asks', () => {
    expect(afterDeck(['no', 'yes'], false)).toBe('send')
    expect(afterDeck(['no', 'like', 'no'], false)).toBe('batch')
    expect(afterDeck(['no', 'no', 'no', 'no'], true)).toBe('ask')
    expect(afterDeck(['no', 'no', 'yes'], true)).toBe('send')
  })
})

describe('batchOf (#1586)', () => {
  test('5 films of her round she does not have yet, in its order', () => {
    const round = films('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h')
    expect(batchOf(round, films('b', 'x')).map((f) => f.id)).toEqual([
      'a',
      'c',
      'd',
      'e',
      'f',
    ])
    expect(BATCH_SIZE).toBe(5)
    expect(batchOf(films('a'), films('a'))).toEqual([])
  })
})

describe('noChanges (#1586)', () => {
  test('a new não is saved, a não she took back is undone, a Nunca mais waits', () => {
    const deck = films('a', 'b', 'c')
    expect(noChanges(deck, ['no', 'never'], new Set())).toEqual({
      save: ['a'],
      undo: [],
    })
    expect(noChanges(deck, ['yes'], new Set(['a']))).toEqual({
      save: [],
      undo: ['a'],
    })
    expect(noChanges(deck, ['no'], new Set(['a']))).toEqual({
      save: [],
      undo: [],
    })
  })
})

describe('afterUndo (#1586)', () => {
  test('a card that came in its place and she has not reached goes', () => {
    const deck = films('a', 'b', 'c', 'r', 'd')
    expect(afterUndo(deck, 3, 3, ['r']).films.map((f) => f.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ])
    // Reached already: it stays.
    expect(afterUndo(deck, 4, 3, ['r']).films).toBe(deck)
  })

  test('a batch she has not reached goes whole, to be worked out again', () => {
    const deck = films('a', 'b', 'c', 'x', 'y')
    expect(afterUndo(deck, 2, 3, [])).toEqual({
      films: films('a', 'b', 'c'),
      batchAt: null,
    })
  })
})
