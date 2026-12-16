import { describe, expect, test } from 'vite-plus/test'
import { inCredits, skipAt } from './skip-markers'

const markers = {
  recap: { start: 0, end: 8.5 },
  intro: { start: 10, end: 30 },
  credits: { start: 50, end: 60 },
}

describe('skipAt', () => {
  test('inside the recap or the intro, the button says which and jumps to its end', () => {
    expect(skipAt(markers, 0)).toEqual({ label: 'Pular resumo', to: 8.5 })
    expect(skipAt(markers, 12)).toEqual({ label: 'Pular abertura', to: 30 })
  })

  test('outside them, and in the last half second of one, there is no button', () => {
    expect(skipAt(markers, 9)).toBeUndefined()
    expect(skipAt(markers, 29.6)).toBeUndefined()
    expect(skipAt(markers, 40)).toBeUndefined()
    expect(skipAt(markers, 52)).toBeUndefined()
  })

  test('an episode without markers never has a button', () => {
    expect(skipAt(undefined, 12)).toBeUndefined()
    expect(skipAt({}, 12)).toBeUndefined()
  })
})

describe('inCredits', () => {
  test('from where the credits start', () => {
    expect(inCredits(markers, 49.9)).toBe(false)
    expect(inCredits(markers, 50)).toBe(true)
    expect(inCredits(markers, 60)).toBe(true)
  })

  test('never without a credits marker', () => {
    expect(inCredits({ intro: markers.intro }, 59)).toBe(false)
    expect(inCredits(undefined, 59)).toBe(false)
  })
})
