import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'
import { expect, it, describe, test } from 'vite-plus/test'
import { cursorListQuery } from './infinite-list'
import {
  BATCH_SIZE,
  afterDeck,
  afterUndo,
  batchOf,
  noChanges,
} from './vote-live'

// A list that grows as it scrolls, read again while its order changes
// (#1723): Explorar's Nota prevista order reads its pages again every 5 s
// while her Notas previstas are computed, and the order of the first page
// changes when they are done. Refetching reads every page again from the
// new first page, each with the cursor the page before it gave, so the
// list never splices pages of two orders.

interface Page {
  readonly films: ReadonlyArray<string>
  readonly next: string | null
}

/** Six films in pages of two, in the order of `order()`; the cursor names
 * the order it came from and the place, as the engine's does. */
const reader =
  (order: () => { name: string; films: string[] }) =>
  async (cursor: string | undefined): Promise<Page> => {
    const { name, films } = order()
    const [of, at] = cursor === undefined ? [name, 0] : cursor.split(':')
    // A cursor of the other order goes on in that order, as a Mais votados
    // cursor goes on while the Notas previstas are computed.
    const list = of === name ? films : OTHER[of as keyof typeof OTHER]
    const from = Number(at)
    const next = from + 2 < list.length ? `${of}:${from + 2}` : null
    return { films: list.slice(from, from + 2), next }
  }

const OTHER = {
  votes: ['a', 'b', 'c', 'd', 'e', 'f'],
  predicted: ['f', 'c', 'a', 'e', 'b', 'd'],
}

it('refetching reads every page again from the new first page', async () => {
  let current: 'votes' | 'predicted' = 'votes'
  const client = new QueryClient()
  const observer = new InfiniteQueryObserver(
    client,
    cursorListQuery(
      ['list'],
      reader(() => ({ name: current, films: OTHER[current] })),
      (page: Page) => page.next,
    ),
  )
  await observer.refetch()
  await observer.fetchNextPage()
  expect(observer.getCurrentResult().data?.pages.length).toBe(2)

  current = 'predicted'
  await observer.refetch()

  const films = observer
    .getCurrentResult()
    .data!.pages.flatMap((page) => page?.films ?? [])
  expect(films).toEqual(['f', 'c', 'a', 'e'])
  client.clear()
})

// Each não saved at once and the refill when her deck ends (#1586): the
// rules, as plain data.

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
