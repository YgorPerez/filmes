// What the request's label leaves out of the acrescentares (#1352).
import { describe, expect, it } from 'vite-plus/test'
import { echoes, repeatsLabel } from './billboard-request'

describe('an acrescentar the label already says', () => {
  const items = ['Vocês dois', 'até 1h40', 'leve']

  it('is one of its items, or a time its duration says', () => {
    expect(echoes('Leve', items)).toBe(true)
    expect(echoes('algo mais curto, até 1h40', items)).toBe(true)
  })

  it('is not words the label does not say', () => {
    expect(echoes('nada de terror', items)).toBe(false)
    expect(echoes('até 2h', items)).toBe(false)
    expect(echoes('algo de 1999', items)).toBe(false)
  })
})

describe('her note when the label already says it (#1407)', () => {
  const items = ['Vocês três', 'até 1h40', 'leve', 'pra rir']

  it('repeats the label: the same facts, in her words', () => {
    expect(repeatsLabel('algo leve pra rir, até 1h40', items)).toBe(true)
    expect(repeatsLabel('Leve', items)).toBe(true)
  })

  it('says more than the label: kept', () => {
    expect(repeatsLabel('algo leve pra ver com a vó', items)).toBe(false)
    expect(repeatsLabel('um filme', items)).toBe(false)
  })
})
