import { describe, expect, it } from 'vite-plus/test'
import { transitionAnswer, type Sample } from './transition-timing.ts'

const sample = (at: number, over: Partial<Sample> = {}): Sample => ({
  at,
  tab: 'today',
  current: 'today',
  page: 'Início',
  busy: false,
  hit: true,
  y: 0,
  menu: null,
  look: '',
  ...over,
})
const marked = { tab: 'explore' }
const there = { tab: 'explore', current: 'explore', page: 'Explorar' }

describe('a tab', () => {
  const wanted = { kind: 'page', tab: 'explore', page: 'Explorar' } as const

  it('answers with its mark, and is ready with its page, past the skeleton', () => {
    const samples = [
      sample(90),
      sample(110),
      sample(140, marked),
      sample(200, { ...there, busy: true }),
      sample(300, there),
      sample(320, there),
    ]
    expect(transitionAnswer(samples, 100, wanted)).toEqual({
      answered: 40,
      ready: 200,
      strayed: false,
      agree: true,
    })
  })

  it('strays when another tab takes the mark after it', () => {
    const samples = [sample(110, marked), sample(120), sample(300, there)]
    expect(transitionAnswer(samples, 100, wanted)).toMatchObject({
      answered: 10,
      ready: 200,
      strayed: true,
      agree: true,
    })
  })

  it('does not agree when the mark, the page or what a tap reaches is of another tab', () => {
    for (const wrong of [
      { tab: 'today' },
      { current: 'today' },
      { page: 'Início' },
      { hit: false },
    ])
      expect(
        transitionAnswer([sample(110, { ...there, ...wrong })], 100, wanted)
          .agree,
      ).toBe(false)
  })

  it('never answers when the mark never comes', () => {
    expect(transitionAnswer([sample(110)], 100, wanted)).toMatchObject({
      answered: null,
      ready: null,
      agree: false,
    })
  })

  it('is ready only at the place it was left at, where one is asked', () => {
    const back = { ...wanted, y: 600 }
    const samples = [sample(110, there), sample(150, { ...there, y: 600 })]
    expect(transitionAnswer(samples, 100, back)).toMatchObject({
      answered: 10,
      ready: 50,
      agree: true,
    })
    expect(transitionAnswer(samples.slice(0, 1), 100, back)).toMatchObject({
      ready: null,
      agree: false,
    })
  })
})

describe('a menu', () => {
  it('answers as it shows, and is ready once it holds its choices and stops', () => {
    const samples = [
      sample(110),
      sample(150, { menu: 0, look: '300 1' }),
      sample(170, { menu: 5, look: '200 1' }),
      sample(190, { menu: 5, look: '100 1' }),
      sample(210, { menu: 5, look: '100 1' }),
    ]
    expect(transitionAnswer(samples, 100, { kind: 'menu' })).toEqual({
      answered: 50,
      ready: 90,
      strayed: false,
      agree: true,
    })
  })

  it('answers a close as it starts to leave, and is ready once it is gone', () => {
    const open = { menu: 5, look: '100 1' }
    const samples = [
      sample(90, open),
      sample(110, open),
      sample(130, { ...open, look: '140 1' }),
      sample(150),
    ]
    expect(transitionAnswer(samples, 100, { kind: 'closed' })).toMatchObject({
      answered: 30,
      ready: 50,
      agree: true,
    })
  })
})
