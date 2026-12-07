// @vitest-environment happy-dom
// The design system's preview of Explorar (#986): the filters open on a
// draft, apply to the grid, come off from the band, and Desfazer brings
// them back.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ExplorePreview } from './explore-preview'

afterEach(cleanup)

const sheet = () => within(screen.getByRole('dialog', { name: 'Filtros' }))

describe('ExplorePreview', () => {
  it('filters, takes a filter off from the band, and undoes it', async () => {
    render(<ExplorePreview />)
    expect(screen.getByText('15 filmes')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Filtros' }))
    await userEvent.click(sheet().getByRole('button', { name: /^Brasil/ }))
    await userEvent.click(sheet().getByRole('button', { name: 'Ver 4 filmes' }))
    expect(screen.getByText('4 filmes')).toBeTruthy()
    expect(screen.getByText('Escolha do app')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Tirar Brasil' }))
    expect(screen.getByText('15 filmes')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(screen.getByText('4 filmes')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Tirar Brasil' }))
    await userEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull()
  })

  it('keeps the band when the sheet closes without Ver', async () => {
    render(<ExplorePreview initialFilters={{ genre: { Drama: 'include' } }} />)
    await userEvent.click(screen.getByRole('button', { name: /^Filtros · 1/ }))
    await userEvent.click(sheet().getByRole('button', { name: /^Brasil/ }))
    await userEvent.click(sheet().getByRole('button', { name: 'Fechar' }))
    expect(screen.getByText('10 filmes')).toBeTruthy()
  })

  it('shows the empty state, which clears the filters', async () => {
    render(
      <ExplorePreview
        initialFilters={{
          genre: { Terror: 'include' },
          country: { Brasil: 'include' },
        }}
      />,
    )
    expect(
      screen.getByRole('heading', { name: 'Nenhum filme com esses filtros' }),
    ).toBeTruthy()
    await userEvent.click(
      screen.getByRole('button', { name: 'Limpar filtros' }),
    )
    expect(screen.getByText('15 filmes')).toBeTruthy()
  })

  it('waits with the grid’s skeletons and says so', () => {
    render(<ExplorePreview loading />)
    expect(screen.getByText('Carregando filmes')).toBeTruthy()
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull()
  })

  it('switches between films and shows', async () => {
    render(<ExplorePreview />)
    await userEvent.click(screen.getByRole('radio', { name: 'Séries' }))
    expect(screen.getByRole('radio', { name: 'Séries' })).toHaveProperty(
      'checked',
      true,
    )
  })
})
