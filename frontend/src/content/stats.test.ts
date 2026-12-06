// The year tab of the Estatísticas in the address (#621).
import { describe, expect, it } from 'vite-plus/test'
import { searchYear } from './stats'

describe('searchYear', () => {
  it('reads a year of four digits, as text or as the number the router parsed', () => {
    expect(searchYear('2025')).toBe(2025)
    expect(searchYear(2024)).toBe(2024)
  })

  it('is all time for anything else', () => {
    for (const value of [undefined, '', 'tudo', '25', '20251', 2025.5, null])
      expect(searchYear(value)).toBeNull()
  })
})
