import { describe, expect, it } from 'vite-plus/test'
import { shelfAnswer, type Sample } from './shelf-timing.ts'

const sample = (at: number, over: Partial<Sample> = {}): Sample => ({
  at,
  x: 0,
  y: 0,
  focus: null,
  title: null,
  whole: ['a', 'b'],
  blank: [],
  wrong: [],
  ...over,
})
const second = { whole: ['c', 'd'] }

describe('a command that pages the row', () => {
  const wanted = { kind: 'page', dir: 1, card: 'c' } as const

  it('answers as the row moves the asked way, lands with the asked card in place, and is ready with its pictures', () => {
    const samples = [
      sample(90),
      sample(110),
      sample(130, { x: 40 }),
      sample(300, { x: 312, ...second, blank: ['c'] }),
      sample(320, { x: 312, ...second, blank: ['c'] }),
      sample(400, { x: 312, ...second }),
    ]
    expect(shelfAnswer(samples, 100, wanted)).toEqual({
      answered: 30,
      landed: 200,
      ready: 300,
      blank: 1,
      blankCardMs: 100,
      wrong: 0,
    })
  })

  it('counts each visible blank until the next sample, including overlapping blanks', () => {
    const samples = [
      sample(90, { blank: ['a'] }),
      sample(110, { blank: ['c', 'd'] }),
      sample(130, { blank: ['d'] }),
      sample(180),
    ]
    expect(shelfAnswer(samples, 100, wanted).blankCardMs).toBe(90)
  })

  it('counts blanks from the first press but times the response from the last', () => {
    const samples = [
      sample(90, { blank: ['a'] }),
      sample(110, { blank: ['c'] }),
      sample(160),
      sample(210, { x: 312, ...second }),
    ]
    expect(shelfAnswer(samples, 200, wanted, 100)).toMatchObject({
      answered: 10,
      landed: 10,
      ready: 10,
      blank: 1,
      blankCardMs: 50,
    })
  })

  it('takes no movement the other way for an answer, nor a stop short of the card', () => {
    const samples = [
      sample(90, { x: 312 }),
      sample(110, { x: 200 }),
      sample(130, { x: 200 }),
    ]
    expect(shelfAnswer(samples, 100, wanted)).toMatchObject({
      answered: null,
      landed: null,
      ready: null,
    })
  })

  it('lands only where the row stays, and at the place a burst should end', () => {
    const samples = [
      sample(90),
      sample(110, { x: 312, ...second }),
      sample(130, { x: 624, whole: ['e'] }),
      sample(150, { x: 312, ...second }),
    ]
    expect(shelfAnswer(samples, 100, wanted).landed).toBe(50)
    expect(shelfAnswer(samples, 100, { ...wanted, to: 624 }).landed).toBeNull()
  })

  it('counts the cards that showed another title’s picture', () => {
    const samples = [
      sample(90),
      sample(110, { x: 312, ...second, wrong: ['c', 'd'] }),
      sample(130, { x: 312, ...second }),
    ]
    expect(shelfAnswer(samples, 100, wanted)).toMatchObject({
      landed: 10,
      ready: 30,
      wrong: 2,
    })
  })
})

describe('the other commands of a shelf', () => {
  it('has the focus on the asked card', () => {
    const samples = [
      sample(90, { focus: 'a' }),
      sample(110, { focus: 'a' }),
      sample(130, { focus: 'b' }),
    ]
    expect(
      shelfAnswer(samples, 100, { kind: 'focus', card: 'b' }),
    ).toMatchObject({ answered: 30, landed: 30, ready: 30 })
  })

  it('scrolls the page the asked way', () => {
    const samples = [sample(90, { y: 50 }), sample(110, { y: 10 })]
    expect(
      shelfAnswer(samples, 100, { kind: 'scroll', dir: -1 }).answered,
    ).toBe(10)
    expect(
      shelfAnswer(samples, 100, { kind: 'scroll', dir: 1 }).answered,
    ).toBeNull()
  })

  it('opens the page of the asked title, not another one', () => {
    const samples = [
      sample(90),
      sample(900, { title: '/filme/a' }),
      sample(950, { title: '/filme/b' }),
    ]
    expect(
      shelfAnswer(samples, 100, { kind: 'title', href: '/filme/b' }).answered,
    ).toBe(850)
  })
})
