import { describe, expect, it } from 'vite-plus/test'
import { titleAnswer, type Sample } from './title-timing.ts'

const sample = (at: number, over: Partial<Sample> = {}): Sample => ({
  at,
  title: '/filme/a A',
  busy: false,
  tab: 'sobre',
  part: 'sobre',
  items: 1,
  card: null,
  held: false,
  blank: 0,
  wrong: 0,
  ...over,
})

describe('a part of a title', () => {
  const wanted = { kind: 'part', part: 'elenco', items: 10 } as const
  const cast = { tab: 'elenco', part: 'elenco', items: 10 }

  it('answers with the mark on its tab, is ready with all it holds, and then has its pictures', () => {
    const samples = [
      sample(90),
      sample(110),
      sample(130, { ...cast, items: 0 }),
      sample(150, { ...cast, blank: 4 }),
      sample(170, cast),
    ]
    expect(titleAnswer(samples, 100, wanted)).toEqual({
      answered: 30,
      ready: 50,
      art: 70,
      strayed: false,
      stale: 0,
      blank: 4,
      wrong: 0,
      agree: true,
    })
  })

  it('is not ready while the part waits for its controls', () => {
    const samples = [sample(110, { ...cast, busy: true }), sample(180, cast)]
    expect(titleAnswer(samples, 100, wanted)).toMatchObject({
      answered: 10,
      ready: 80,
    })
  })

  it('counts the frames whose mark and part are of two tabs', () => {
    const samples = [
      sample(110, { tab: 'elenco' }),
      sample(130, { tab: 'elenco' }),
      sample(150, cast),
    ]
    expect(titleAnswer(samples, 100, wanted)).toMatchObject({
      answered: 10,
      ready: 50,
      stale: 2,
    })
  })

  it('strays when the mark leaves it, and does not agree when it ends elsewhere', () => {
    const samples = [sample(110, cast), sample(130)]
    expect(titleAnswer(samples, 100, wanted)).toMatchObject({
      answered: 10,
      ready: null,
      art: null,
      strayed: true,
      agree: false,
    })
  })
})

describe('a title', () => {
  const wanted = { kind: 'title', title: '/filme/b B' } as const

  it('answers with its own page, not with the one before it', () => {
    const samples = [
      sample(90),
      sample(110),
      sample(400, { title: '/filme/b B', busy: true }),
      sample(420, { title: '/filme/b B', blank: 1 }),
      sample(500, { title: '/filme/b B' }),
    ]
    expect(titleAnswer(samples, 100, wanted)).toMatchObject({
      answered: 300,
      ready: 320,
      art: 400,
      stale: 0,
      agree: true,
    })
  })

  it('counts another title’s page drawn after the press', () => {
    const samples = [
      sample(90, { title: null }),
      sample(110, { title: '/filme/c C' }),
      sample(300, { title: '/filme/b B' }),
    ]
    expect(titleAnswer(samples, 100, wanted)).toMatchObject({
      answered: 200,
      stale: 1,
    })
  })
})

describe('the way back', () => {
  const wanted = { kind: 'card', at: 300 } as const
  const home = { title: null, tab: null, part: null, items: 0 }

  it('answers once the card she opened is in sight, and is ready where she left it', () => {
    const samples = [
      sample(90),
      sample(110, home),
      sample(200, { ...home, card: 700 }),
      sample(220, { ...home, card: 301, blank: 2 }),
      sample(260, { ...home, card: 301 }),
    ]
    expect(titleAnswer(samples, 100, wanted)).toMatchObject({
      answered: 100,
      ready: 120,
      art: 160,
      agree: true,
    })
  })

  it('does not agree with the card in another place', () => {
    const samples = [sample(90), sample(110, { ...home, card: 340 })]
    expect(titleAnswer(samples, 100, wanted)).toMatchObject({
      ready: null,
      agree: false,
    })
  })
})
