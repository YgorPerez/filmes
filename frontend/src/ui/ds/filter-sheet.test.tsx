// @vitest-environment happy-dom
import { describe, afterEach, beforeAll, expect, it, vi } from 'vite-plus/test'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { OPEN_VALUES } from '@filmes/finder/filter-navigation'
import type { FilterGroup } from './filter-sheet'
import { FilterSheet } from './filter-sheet-panel'
import { preloadSheet } from './sheet'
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

describe('filter-sheet', () => {
  // The filter sheet (#986): three-state chips, several at once, a live
  // count, Limpar per group and Limpar tudo, long groups that open in place.

  // The open sheet's module, loaded as a press on a page would.
  beforeAll(preloadSheet)
  afterEach(cleanup)

  const LONG: FilterGroup = {
    id: 'country',
    title: 'País',
    options: Array.from({ length: OPEN_VALUES + 3 }, (_, i) => ({
      value: `p${i}`,
      label: `País ${i}`,
    })),
  }

  const GENRES: FilterGroup = {
    id: 'genre',
    title: 'Gênero',
    options: [
      { value: 'Drama', label: 'Drama' },
      { value: 'Terror', label: 'Terror' },
    ],
  }

  const byGenres = (f: FilterState) =>
    100 - Object.keys(f.genre ?? {}).length * 10
  const ignore = () => {}

  const SERVICES: FilterGroup = {
    id: 'service',
    title: 'Onde assistir',
    options: [{ value: '8', label: 'Netflix' }],
    uncounted: true,
  }

  function Harness({
    initial = EMPTY_FILTERS,
    count = byGenres,
    onApply = ignore,
    use,
  }: {
    initial?: FilterState
    count?: (f: FilterState) => number | null
    onApply?: () => void
    use?: boolean
  }) {
    const [filters, setFilters] = useState(initial)
    return (
      <FilterSheet
        open
        onClose={() => {}}
        groups={[GENRES, SERVICES, LONG]}
        filters={filters}
        onChange={setFilters}
        onClear={
          activeCount(filters) > 0 ? () => setFilters(EMPTY_FILTERS) : undefined
        }
        resultCount={count(filters)}
        onApply={onApply}
        use={use}
      />
    )
  }

  const sheet = () => within(screen.getByRole('dialog', { name: 'Filtros' }))

  describe('FilterSheet', () => {
    it('includes, then excludes, then frees a chip, and the count follows', async () => {
      const onApply = vi.fn<() => void>()
      render(<Harness onApply={onApply} />)
      expect(
        sheet().getByRole('button', { name: 'Ver 100 filmes' }),
      ).toBeTruthy()
      const drama = () => sheet().getByRole('button', { name: /^Drama/ })
      await userEvent.click(drama())
      expect(drama().textContent).toContain('incluído')
      expect(sheet().getByText('1 escolhido')).toBeTruthy()
      await userEvent.click(drama())
      expect(drama().textContent).toContain('excluído')
      // An exclusion is no choice (#1227).
      expect(sheet().getByText('1 excluído')).toBeTruthy()
      await userEvent.click(sheet().getByRole('button', { name: /^Terror/ }))
      expect(sheet().getByText('1 escolhido · 1 excluído')).toBeTruthy()
      await userEvent.click(
        sheet().getByRole('button', { name: 'Ver 80 filmes' }),
      )
      expect(onApply).toHaveBeenCalledOnce()
      await userEvent.click(drama())
      expect(drama().dataset.state).toBe('none')
    })

    it('clears one group with its Limpar and everything with Limpar tudo', async () => {
      render(
        <Harness
          initial={{ genre: { Drama: 'include' }, country: { p1: 'exclude' } }}
        />,
      )
      await userEvent.click(
        sheet().getByRole('button', { name: 'Limpar Gênero' }),
      )
      expect(
        sheet().getByRole('button', { name: /^Drama/ }).dataset.state,
      ).toBe('none')
      expect(
        sheet().getByRole('button', { name: /^País 1(?!\d)/ }).dataset.state,
      ).toBe('exclude')
      const all = sheet().getByRole('button', { name: 'Limpar tudo' })
      await userEvent.click(all)
      // Nothing left to clear: Limpar tudo is gone.
      expect(sheet().queryByRole('button', { name: 'Limpar tudo' })).toBeNull()
    })
  })

  describe('FilterSheet, second part', () => {
    it('folds a long group, keeps a hidden value that is on, and opens it', async () => {
      const last = `País ${OPEN_VALUES + 2}`
      render(
        <Harness
          initial={{ country: { [`p${OPEN_VALUES + 2}`]: 'include' } }}
        />,
      )
      expect(
        sheet().getByRole('button', { name: new RegExp(`^${last}`) }),
      ).toBeTruthy()
      expect(sheet().queryByRole('button', { name: /^País 13/ })).toBeNull()
      const more = sheet().getByRole('button', {
        name: `Ver todos os ${OPEN_VALUES + 3}`,
      })
      await userEvent.click(more)
      expect(sheet().getByRole('button', { name: /^País 13/ })).toBeTruthy()
      await userEvent.click(sheet().getByRole('button', { name: 'Ver menos' }))
      expect(sheet().queryByRole('button', { name: /^País 13/ })).toBeNull()
    })

    it('says it is counting, and refuses to show nothing', () => {
      const { unmount } = render(<Harness count={() => null} />)
      expect(sheet().getByText('Contando…')).toBeTruthy()
      unmount()
      render(<Harness count={() => 0} />)
      expect(
        sheet().getByRole('button', { name: 'Nenhum filme com esses filtros' }),
      ).toHaveProperty('disabled', true)
    })

    it('says "até" while a filter the count leaves out is on (#1040)', async () => {
      render(<Harness />)
      const netflix = () => sheet().getByRole('button', { name: /^Netflix/ })
      await userEvent.click(netflix())
      expect(
        sheet().getByRole('button', { name: 'Ver até 100 filmes' }),
      ).toBeTruthy()
      await userEvent.click(netflix())
      expect(
        sheet().getByRole('button', { name: 'Ver até 100 filmes' }),
      ).toBeTruthy()
      await userEvent.click(netflix())
      expect(
        sheet().getByRole('button', { name: 'Ver 100 filmes' }),
      ).toBeTruthy()
    })

    it('fills a form with "Usar filtros", the count beside it (#1040)', () => {
      render(<Harness use />)
      expect(
        sheet().getByRole('button', { name: 'Usar filtros · 100 filmes' }),
      ).toBeTruthy()
    })
  })

  describe('FilterSheet, third part', () => {
    it('keeps the rule of the taps by the button and gives no chip a count (#1040)', () => {
      render(<Harness />)
      const button = sheet().getByRole('button', { name: 'Ver 100 filmes' })
      expect(button.closest('footer')?.textContent).toContain(
        'Um toque inclui, outro exclui, o terceiro tira.',
      )
      expect(sheet().getByRole('button', { name: /^Drama/ }).textContent).toBe(
        'Drama',
      )
    })

    it('names one result in the singular', () => {
      render(<Harness count={() => 1} />)
      expect(sheet().getByRole('button', { name: 'Ver 1 filme' })).toBeTruthy()
    })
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
