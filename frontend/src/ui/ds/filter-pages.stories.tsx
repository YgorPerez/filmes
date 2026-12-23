import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import {
  openFilters,
  type FilterNavigation,
} from '@filmes/finder/filter-navigation'
import { FilterPages } from './filter-pages'
import { EMPTY_FILTERS, type FilterState } from './filter-state'
import { dark, filterSample, light, SAMPLE_GROUPS } from './theme-decorators'

// The phone's filters (spec #2709 D7, #2717): the first screen, with the
// main facets open and the others under Mais filtros (#2969), and a facet's
// own, with the count live in the foot. Rápidos over a real draft is in
// Screens/Explorar.

const meta = {
  title: 'Design system/Filter pages',
  parameters: { axe: true, tapTargets: true },
  component: FilterPages,
  args: {
    navigation: openFilters(),
    onNavigate: fn(),
    groups: SAMPLE_GROUPS,
    filters: {
      genre: { Drama: 'include', Terror: 'exclude' },
      country: { Brasil: 'include', França: 'exclude' },
    },
    more: 2,
    onChange: fn(),
    resultCount: 1284,
    onApply: fn(),
    onClear: fn(),
  },
  decorators: [light],
} satisfies Meta<typeof FilterPages>

export default meta

type Story = StoryObj<typeof meta>

/** Gênero and Década open as chips; País, a row with what it has on. */
export const Facets: Story = {
  play: async () => {
    const screen = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await expect(
      screen.getByRole('button', { name: /^Terror.*excluído/ }),
    ).toBeVisible()
    await expect(
      screen.getByRole('button', { name: /^País.*Brasil, sem França/ }),
    ).toBeVisible()
    await expect(screen.getByText('França')).toHaveRole('deletion')
    await expect(
      screen.getByRole('heading', { name: 'Mais filtros 2 ligados' }),
    ).toBeVisible()
    await expect(
      screen.getByRole('button', { name: 'Ver 1.284 filmes' }),
    ).toBeVisible()
  },
}

/** One facet, with the cycle's rule and Limpar at the foot. */
export const OneFacet: Story = {
  args: { navigation: openFilters('genre') },
  decorators: [dark],
}

/** While the count is on its way, its skeleton holds the button. */
export const Counting: Story = {
  args: { resultCount: null },
}

function Live() {
  const [navigation, setNavigation] = useState<FilterNavigation>(openFilters())
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  return (
    <FilterPages
      navigation={navigation}
      onNavigate={setNavigation}
      groups={SAMPLE_GROUPS}
      filters={filters}
      onChange={setFilters}
      resultCount={filterSample(filters).length}
      onApply={() => {}}
    />
  )
}

/** A main facet's chip changes the count in one tap; another opens its own
 * screen, and Voltar shows the choice on its row. */
export const LiveTwoLevels: Story = {
  render: () => <Live />,
  play: async () => {
    const body = within(document.body)
    const first = within(body.getByRole('dialog', { name: 'Filtros' }))
    const count = () =>
      body.getByRole('button', { name: /^Ver \d+ filmes?$/ }).textContent
    const before = count()
    await userEvent.click(first.getByRole('button', { name: 'Drama' }))
    await expect(count()).not.toBe(before)
    await userEvent.click(first.getByRole('button', { name: /^País/ }))
    const facet = within(body.getByRole('dialog', { name: 'País' }))
    await userEvent.click(facet.getByRole('button', { name: 'Brasil' }))
    await userEvent.click(facet.getByRole('button', { name: 'Voltar' }))
    await expect(
      within(body.getByRole('dialog', { name: 'Filtros' })).getByRole(
        'button',
        { name: /^País.*Brasil/ },
      ),
    ).toBeVisible()
  },
}
