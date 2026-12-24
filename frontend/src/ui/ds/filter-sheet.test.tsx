// @vitest-environment happy-dom
import { describe, afterEach, expect, it } from 'vite-plus/test'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { OPEN_VALUES } from '@filmes/finder/filter-navigation'
import { FilterGroupSection, type FilterGroup } from './filter-sheet'
import {
  EMPTY_FILTERS,
  type FilterState,
  activeCount,
  activeFilters,
  clearGroup,
  cycle,
  nextTriState,
  setState,
  stateOf,
} from './filter-state'

// A group of filters in Ajustar (#1157): three-state chips, Limpar beside
// its title, and a long one that opens in place.
describe('FilterGroupSection', () => {
  afterEach(cleanup)

  const COUNTRIES: FilterGroup = {
    id: 'country',
    title: 'País',
    options: Array.from({ length: OPEN_VALUES + 3 }, (_, i) => ({
      value: `p${i}`,
      label: `País ${i}`,
    })),
  }

  function Harness({ initial = EMPTY_FILTERS }: { initial?: FilterState }) {
    const [filters, setFilters] = useState(initial)
    return (
      <FilterGroupSection
        group={COUNTRIES}
        filters={filters}
        onChange={setFilters}
      />
    )
  }
  const chip = (name: string) =>
    screen.queryByRole('button', { name: new RegExp(`^${name}(?!\\d)`) })

  it('counts what is on by its side, and Limpar takes it off', async () => {
    render(<Harness initial={{ country: { p1: 'include', p2: 'exclude' } }} />)
    expect(screen.getByText('1 escolhido · 1 excluído')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Limpar País' }))
    expect(chip('País 1')?.dataset.state).toBe('none')
    expect(screen.queryByRole('button', { name: 'Limpar País' })).toBeNull()
  })

  it('folds a long group, keeps a hidden value that is on, and opens it', async () => {
    const last = OPEN_VALUES + 2
    render(<Harness initial={{ country: { [`p${last}`]: 'include' } }} />)
    expect(chip(`País ${last}`)).toBeTruthy()
    expect(chip(`País ${last - 1}`)).toBeNull()
    await userEvent.click(
      screen.getByRole('button', { name: `Ver todos os ${OPEN_VALUES + 3}` }),
    )
    expect(chip(`País ${last - 1}`)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Ver menos' }))
    expect(chip(`País ${last - 1}`)).toBeNull()
  })
})

describe('a long list by letter (#3372)', () => {
  afterEach(cleanup)

  it('shows every value under its letter', async () => {
    const names = ['Índia', 'Irã', 'Áustria', 'Brasil']
    const group: FilterGroup = {
      id: 'countries',
      title: 'País',
      letters: true,
      options: [
        ...Array.from({ length: OPEN_VALUES }, (_, i) => `Congo ${i}`),
        ...names,
      ].map((label) => ({ value: label, label })),
    }
    render(
      <FilterGroupSection
        group={group}
        filters={EMPTY_FILTERS}
        onChange={() => {}}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Áustria' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Ver todos/ }))
    expect(
      within(screen.getByRole('group', { name: 'País, I' }))
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['Índia', 'Irã'])
  })
})

describe('filter-state', () => {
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
})
