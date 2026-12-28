import { describe, expect, it } from 'vite-plus/test'
import { searchAnswer, type SearchSample } from './search-timing.ts'

const sample = (
  at: number,
  over: Partial<SearchSample> = {},
): SearchSample => ({
  at,
  text: '',
  focused: true,
  pending: false,
  empty: false,
  cards: ['a', 'b'],
  sheet: null,
  shown: 0,
  blank: [],
  wrong: [],
  ...over,
})

describe('a key in the search box', () => {
  it('answers in the first frame that shows the whole text asked', () => {
    const samples = [
      sample(90, { text: 'f' }),
      sample(110, { text: 'f' }),
      sample(130, { text: 'fa' }),
    ]
    expect(
      searchAnswer(samples, 100, { kind: 'text', texts: ['fa'] }).answered,
    ).toBe(30)
  })

  it('answers with the text of a later key too, when both are drawn at once', () => {
    const samples = [
      sample(90, { text: 'f' }),
      sample(110, { text: 'f' }),
      sample(230, { text: 'far' }),
    ]
    expect(
      searchAnswer(samples, 100, { kind: 'text', texts: ['fa', 'far'] }),
    ).toMatchObject({ answered: 130, landed: 130 })
  })
})

describe('a search', () => {
  const wanted = { kind: 'list', text: 'farol', cards: ['c'] } as const
  const typed = { text: 'farol' }
  const found = { ...typed, cards: ['c'] }

  it('is acknowledged by the skeletons, answered by its own titles and ready with their pictures', () => {
    const samples = [
      sample(90, typed),
      sample(110, typed),
      sample(130, { ...typed, pending: true, cards: [] }),
      sample(300, { ...found, blank: ['c'] }),
      sample(400, found),
    ]
    expect(searchAnswer(samples, 100, wanted)).toEqual({
      acknowledged: 30,
      answered: 200,
      landed: 200,
      ready: 300,
      blank: 1,
      wrong: 0,
    })
  })

  it('has not landed when an older search takes its place', () => {
    const samples = [sample(90, typed), sample(110, found), sample(130, typed)]
    expect(searchAnswer(samples, 100, wanted)).toMatchObject({
      answered: 10,
      landed: null,
    })
  })

  it('takes the words of an empty list for the answer of one with no titles', () => {
    const nothing = { ...typed, cards: [] }
    const samples = [
      sample(90, typed),
      sample(110, nothing),
      sample(130, { ...nothing, empty: true }),
    ]
    expect(searchAnswer(samples, 100, { ...wanted, cards: [] }).answered).toBe(
      30,
    )
  })
})

describe('the sheet of a title', () => {
  it('is acknowledged as it comes in sight and answered by the asked name', () => {
    const samples = [
      sample(90),
      sample(110, { sheet: '', shown: 0 }),
      sample(130, { sheet: '', shown: 80 }),
      sample(300, { sheet: 'O Farol de Areia', shown: 440 }),
    ]
    const open = (name: string) =>
      searchAnswer(samples, 100, { kind: 'sheet', name })
    expect(open('O Farol de Areia')).toMatchObject({
      acknowledged: 30,
      answered: 200,
      landed: 200,
    })
    expect(open('Maré Baixa').answered).toBeNull()
  })

  it('answers the way back as it leaves, and lands on the same search', () => {
    const list = { text: 'farol', cards: ['c'] }
    const samples = [
      sample(90, { ...list, sheet: 'O Farol de Areia', shown: 440 }),
      sample(110, { ...list, sheet: 'O Farol de Areia', shown: 440 }),
      sample(130, { ...list, sheet: 'O Farol de Areia', shown: 300 }),
      sample(320, list),
    ]
    expect(
      searchAnswer(samples, 100, { kind: 'closed', ...list }),
    ).toMatchObject({ answered: 30, landed: 220 })
    expect(
      searchAnswer(samples, 100, { kind: 'closed', ...list, text: '' }).landed,
    ).toBeNull()
  })
})

it('has the focus in the box', () => {
  const samples = [
    sample(90, { focused: false }),
    sample(110, { focused: false }),
    sample(130),
  ]
  expect(searchAnswer(samples, 100, { kind: 'focus' }).answered).toBe(30)
})
