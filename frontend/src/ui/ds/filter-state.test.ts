import { describe, expect, it } from 'vite-plus/test'
import {
  activeCount,
  activeFilters,
  clearGroup,
  cycle,
  EMPTY_FILTERS,
  nextTriState,
  setState,
  stateOf,
} from './filter-state'

describe('filter state', () => {
  it('moves a chip from nothing to included to excluded and back', () => {
    expect(nextTriState('none')).toBe('include')
    expect(nextTriState('include')).toBe('exclude')
    expect(nextTriState('exclude')).toBe('none')
  })

  it('keeps several values on in a group, each in its own state', () => {
    let f = cycle(EMPTY_FILTERS, 'genre', 'Drama')
    f = cycle(f, 'genre', 'Comédia')
    f = cycle(cycle(f, 'genre', 'Terror'), 'genre', 'Terror')
    expect(stateOf(f, 'genre', 'Drama')).toBe('include')
    expect(stateOf(f, 'genre', 'Comédia')).toBe('include')
    expect(stateOf(f, 'genre', 'Terror')).toBe('exclude')
    expect(stateOf(f, 'genre', 'Ação')).toBe('none')
    expect(activeCount(f, 'genre')).toBe(3)
  })

  it('drops a value set back to nothing, and the group it empties', () => {
    const f = setState(EMPTY_FILTERS, 'country', 'Brasil', 'include')
    expect(setState(f, 'country', 'Brasil', 'none')).toEqual({})
  })

  it('counts across groups and clears one group alone', () => {
    let f = cycle(EMPTY_FILTERS, 'genre', 'Drama')
    f = cycle(f, 'decade', '1990')
    expect(activeCount(f)).toBe(2)
    expect(activeCount(clearGroup(f, 'genre'))).toBe(1)
    expect(activeCount(f, 'mood')).toBe(0)
  })

  it('lists the values that are on for the band over the results', () => {
    let f = cycle(EMPTY_FILTERS, 'genre', 'Drama')
    f = setState(f, 'mood', 'tenso', 'exclude')
    expect(activeFilters(f)).toEqual([
      { group: 'genre', value: 'Drama', state: 'include' },
      { group: 'mood', value: 'tenso', state: 'exclude' },
    ])
  })
})
