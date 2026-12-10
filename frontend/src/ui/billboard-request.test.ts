// What the request's label leaves out of the acrescentares (#1352).
import { describe, expect, it } from 'vite-plus/test'
import { echoes } from './billboard-request'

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
