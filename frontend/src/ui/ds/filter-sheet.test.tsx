// @vitest-environment happy-dom
// The filter sheet (#986): three-state chips, several at once, a live
// count, Limpar per group and Limpar tudo, long groups that open in place.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { FilterSheet, GROUP_PREVIEW, type FilterGroup } from './filter-sheet'
import { EMPTY_FILTERS, type FilterState } from './filter-state'

afterEach(cleanup)

const LONG: FilterGroup = {
  id: 'country',
  title: 'País',
  options: Array.from({ length: GROUP_PREVIEW + 3 }, (_, i) => ({
    value: `p${i}`,
    label: `País ${i}`,
  })),
}

const GENRES: FilterGroup = {
  id: 'genre',
  title: 'Gênero',
  options: [
    { value: 'Drama', label: 'Drama', count: 1284 },
    { value: 'Terror', label: 'Terror', count: 310 },
  ],
}

const byGenres = (f: FilterState) =>
  100 - Object.keys(f.genre ?? {}).length * 10
const ignore = () => {}

function Harness({
  initial = EMPTY_FILTERS,
  count = byGenres,
  onApply = ignore,
}: {
  initial?: FilterState
  count?: (f: FilterState) => number | null
  onApply?: () => void
}) {
  const [filters, setFilters] = useState(initial)
  return (
    <FilterSheet
      open
      onClose={() => {}}
      groups={[GENRES, LONG]}
      filters={filters}
      onChange={setFilters}
      resultCount={count(filters)}
      onApply={onApply}
    />
  )
}

const sheet = () => within(screen.getByRole('dialog', { name: 'Filtros' }))

describe('FilterSheet', () => {
  it('includes, then excludes, then frees a chip, and the count follows', async () => {
    const onApply = vi.fn<() => void>()
    render(<Harness onApply={onApply} />)
    expect(sheet().getByRole('button', { name: 'Ver 100 filmes' })).toBeTruthy()
    const drama = () => sheet().getByRole('button', { name: /^Drama/ })
    await userEvent.click(drama())
    expect(drama().textContent).toContain('incluído')
    expect(sheet().getByText('1 escolhido')).toBeTruthy()
    await userEvent.click(drama())
    expect(drama().textContent).toContain('excluído')
    await userEvent.click(sheet().getByRole('button', { name: /^Terror/ }))
    expect(sheet().getByText('2 escolhidos')).toBeTruthy()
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
    expect(sheet().getByRole('button', { name: /^Drama/ }).dataset.state).toBe(
      'none',
    )
    expect(
      sheet().getByRole('button', { name: /^País 1(?!\d)/ }).dataset.state,
    ).toBe('exclude')
    const all = sheet().getByRole('button', { name: 'Limpar tudo' })
    await userEvent.click(all)
    // Nothing left to clear: Limpar tudo is gone.
    expect(sheet().queryByRole('button', { name: 'Limpar tudo' })).toBeNull()
  })

  it('folds a long group, keeps a hidden value that is on, and opens it', async () => {
    const last = `País ${GROUP_PREVIEW + 2}`
    render(
      <Harness
        initial={{ country: { [`p${GROUP_PREVIEW + 2}`]: 'include' } }}
      />,
    )
    expect(
      sheet().getByRole('button', { name: new RegExp(`^${last}`) }),
    ).toBeTruthy()
    expect(sheet().queryByRole('button', { name: /^País 13/ })).toBeNull()
    const more = sheet().getByRole('button', {
      name: `Ver todos os ${GROUP_PREVIEW + 3}`,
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

  it('names one result in the singular', () => {
    render(<Harness count={() => 1} />)
    expect(sheet().getByRole('button', { name: 'Ver 1 filme' })).toBeTruthy()
  })
})
