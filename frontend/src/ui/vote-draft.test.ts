// @vitest-environment happy-dom
import { describe, afterEach, expect, it, vi, test } from 'vite-plus/test'
import {
  clearDraft,
  draftKey,
  readDraft,
  writeDraft,
  BATCH_SIZE,
  afterDeck,
  afterUndo,
  batchOf,
  noChanges,
} from './vote-sides'
import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'
import { cursorListQuery } from './cursor-list'
import { parseDraft } from './rating-draft'
import {
  sending,
  settle,
  undoLast,
  withRating,
  withoutRating,
} from './rating-draft-edits'
import {
  mergeRequestDraft,
  parseRequestDraft,
  type RequestDraft,
} from './request-summary'

describe('vote-draft', () => {
  // The swipe in progress kept across a reload (#967).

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
    clearDraft(key)
    expect(localStorage.getItem(key)).toBeNull()
    expect(readDraft(key, ['a']).votes).toEqual([])
  })

  it('a draft it cannot read is none', () => {
    const none = { films: ['a'], votes: [], rewatch: [] }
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
      films: ['a', 'b', 'c'],
      votes: ['yes', 'no'],
      rewatch: ['b', 'c'],
    })
    // A redo took 'b' out of the deck: its reveria goes with it.
    expect(readDraft(key, ['a', 'c'])).toEqual({
      films: ['a', 'c'],
      votes: ['yes'],
      rewatch: ['c'],
    })
  })

  it('a reveria alone keeps the draft, and without it the draft goes', () => {
    const key = draftKey('s', 'iara', false)
    writeDraft(key, ['a'], [], new Set(['a']))
    expect(readDraft(key, ['a'])).toMatchObject({ votes: [], rewatch: ['a'] })
    writeDraft(key, ['a'], [], new Set())
    expect(localStorage.getItem(key)).toBeNull()
  })

  // The deck she reloads is dealt again after a saved não (#4995): each
  // kept Voto stays with its own title, wherever the title comes back.
  describe('the deck came back changed (#4995)', () => {
    const key = draftKey('s', 'iara', false)
    /** Each title with its Voto, as the deck pairs them: by place. */
    const answered = (deck: readonly string[]) => {
      const kept = readDraft(key, deck)
      return kept.votes.map((vote, i) => [kept.films[i], vote])
    }

    it('a title added at the front keeps every Voto, and is asked next', () => {
      writeDraft(key, ['a', 'b', 'c', 'd'], ['yes', 'love', 'like'])
      expect(answered(['new', 'a', 'b', 'c', 'd'])).toEqual([
        ['a', 'yes'],
        ['b', 'love'],
        ['c', 'like'],
      ])
      expect(readDraft(key, ['new', 'a', 'b', 'c', 'd']).films).toEqual([
        'a',
        'b',
        'c',
        'new',
        'd',
      ])
    })

    it('a title that left takes its Voto with it, never to another title', () => {
      writeDraft(key, ['a', 'b', 'c', 'd'], ['yes', 'no', 'dislike'])
      expect(answered(['a', 'new', 'c', 'd'])).toEqual([
        ['a', 'yes'],
        ['c', 'dislike'],
      ])
    })

    it('a changed order keeps the order she answered in, for Desfazer', () => {
      writeDraft(key, ['a', 'b', 'c'], ['yes', 'like', 'hate'])
      expect(answered(['c', 'a', 'b'])).toEqual([
        ['a', 'yes'],
        ['b', 'like'],
        ['c', 'hate'],
      ])
    })

    it('a draft of another Sessão gives nothing, and stays whole', () => {
      writeDraft(key, ['a', 'b'], ['yes', 'like'])
      const other = draftKey('t', 'iara', false)
      expect(readDraft(other, ['a', 'b']).votes).toEqual([])
      writeDraft(other, ['a', 'b'], [])
      expect(readDraft(key, ['a', 'b']).votes).toEqual(['yes', 'like'])
    })

    it('a shorter deck does not erase the Votos of the titles it lacks', () => {
      writeDraft(key, ['a', 'b', 'c'], ['yes', 'like', 'love'])
      writeDraft(key, ['b', 'new'], ['like'])
      expect(answered(['a', 'b', 'c'])).toEqual([
        ['a', 'yes'],
        ['c', 'love'],
        ['b', 'like'],
      ])
      // A não is on the server: the title that left does not keep it.
      writeDraft(key, ['a', 'b'], ['yes', 'no'])
      writeDraft(key, ['a', 'new'], ['yes'])
      expect(answered(['a', 'b'])).toEqual([['a', 'yes']])
    })

    it('a Voto taken back goes from the draft', () => {
      writeDraft(key, ['a', 'b'], ['yes', 'like'])
      writeDraft(key, ['a', 'b'], ['yes'])
      expect(answered(['a', 'b'])).toEqual([['a', 'yes']])
    })
  })

  // Last: happy-dom keeps the spied setItem past restoreAllMocks.
  it('a storage that refuses keeps nothing and breaks nothing', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    expect(() => writeDraft('k', ['a'], ['yes'])).not.toThrow()
    expect(readDraft('k', ['a']).votes).toEqual([])
  })
})

describe('vote-refill', () => {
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
})

describe('rating-draft', () => {
  // Dar notas's draft in the browser (#923): only what a draft holds is read
  // back, and "Voltar ao anterior" brings the last film back to the card.

  const EMPTY = { ratings: {}, skipped: [], sent: [], history: [] }
  const CAIS = { id: 'tt9000301', title: 'Cais 3', year: 2019 }

  describe('parseDraft', () => {
    it('keeps only a Nota of 1 to 10 with a title, on a film id', () => {
      const text = JSON.stringify({
        ratings: {
          tt1: { title: 'Um', rating: 8, year: 2001 },
          tt2: { title: 'Dois', rating: 8 },
          tt3: { title: 'Três', rating: 11 },
          tt4: { title: 'Quatro', rating: 7.5 },
          tt5: { rating: 6 },
          tt6: 'sete',
          Q7: { title: 'Sete', rating: 7 },
        },
        skipped: ['tt8', 9],
        sent: 'tt1',
        history: ['tt1', 'tt8'],
      })
      expect(parseDraft(text)).toEqual({
        ratings: {
          tt1: { title: 'Um', year: 2001, rating: 8 },
          tt2: { title: 'Dois', year: null, rating: 8 },
        },
        skipped: ['tt8'],
        sent: [],
        history: ['tt1', 'tt8'],
      })
    })

    it('reads nothing from no draft, a broken one or one of another shape', () => {
      expect(parseDraft(null)).toEqual(EMPTY)
      expect(parseDraft('{')).toEqual(EMPTY)
      expect(parseDraft('[1]')).toEqual(EMPTY)
      expect(parseDraft('{"ratings": []}')).toEqual(EMPTY)
    })
  })

  describe('the draft’s steps', () => {
    it('takes back the last Nota, then the last Não vi, then nothing', () => {
      const skipped = { ...EMPTY, skipped: ['tt2'], history: ['tt2'] }
      const rated = withRating(skipped, CAIS, 9)
      expect(rated.history).toEqual(['tt2', CAIS.id])
      const back = undoLast(rated)
      expect(back.ratings).toEqual({})
      expect(back.history).toEqual(['tt2'])
      const none = undoLast(back)
      expect(none.skipped).toEqual([])
      expect(undoLast(none)).toBe(none)
    })

    it('keeps a Nota changed while Pronto was on its way', () => {
      const sent = sending(withRating(EMPTY, CAIS, 9))
      expect(settle(sent, true).ratings).toEqual({})
      const changed = settle(withRating(sent, CAIS, 4), true)
      expect(changed.ratings[CAIS.id]?.rating).toBe(4)
    })

    it('takes one film’s Nota out', () => {
      const rated = withRating(EMPTY, CAIS, 9)
      expect(withoutRating(rated, CAIS.id)).toEqual(EMPTY)
    })
  })

  const draft: RequestDraft = {
    controls: [
      { name: 'pedido', value: 'uma comédia' },
      { name: 'parecido', value: 'tt1' },
    ],
  }

  describe('O que assistir? draft', () => {
    it('keeps valid controls, ignoring a broken saved value', () => {
      expect(parseRequestDraft(JSON.stringify(draft))).toEqual(draft)
      expect(parseRequestDraft('{')).toBeNull()
      // A draft of the step by step still opens (#2956).
      expect(parseRequestDraft('{"controls":[],"step":"onde"}')).toEqual({
        controls: [],
      })
    })

    it('adds shortcut seeds to the saved values without removing existing ones', () => {
      expect(
        mergeRequestDraft(draft, { similar: 'tt1,tt2', people: 'iara' }),
      ).toEqual({
        controls: [
          { name: 'pedido', value: 'uma comédia' },
          { name: 'parecido', value: 'tt1,tt2' },
          { name: 'com', value: 'iara' },
        ],
      })
    })
  })
})
