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

// The phone's filters (spec #2709 D7, #2717): the facets' screen and a
// facet's own, with the count live in the foot.

const meta = {
  title: 'Design system/Filter pages',
  parameters: { axe: true, tapTargets: true },
  component: FilterPages,
  args: {
    navigation: openFilters(),
    onNavigate: fn(),
    groups: SAMPLE_GROUPS,
    filters: { genre: { Drama: 'include', Terror: 'exclude' } },
    onChange: fn(),
    resultCount: 1284,
    onApply: fn(),
    toggle: true,
  },
  decorators: [light],
} satisfies Meta<typeof FilterPages>

export default meta

type Story = StoryObj<typeof meta>

/** The facets, each with what it has on. */
export const Facets: Story = {
  play: async () => {
    const screen = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await expect(
      screen.getByRole('button', { name: /^Gênero.*Drama, sem Terror/ }),
    ).toBeVisible()
    await expect(
      screen.getByRole('button', { name: 'Ver 1.284 filmes' }),
    ).toBeVisible()
  },
}

/** One facet, with Incluir/Excluir and Limpar for its values. */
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

/** A facet opens over the facets, a tap changes the count, and Voltar
 * shows it on the facet's line. */
export const LiveTwoLevels: Story = {
  render: () => <Live />,
  play: async () => {
    const body = within(document.body)
    await userEvent.click(
      within(body.getByRole('dialog', { name: 'Filtros' })).getByRole(
        'button',
        { name: /^Gênero/ },
      ),
    )
    const facet = within(body.getByRole('dialog', { name: 'Gênero' }))
    const before = facet.getByRole('button', { name: /^Ver/ }).textContent
    await userEvent.click(facet.getByRole('button', { name: 'Drama' }))
    await expect(
      facet.getByRole('button', { name: /^Ver/ }).textContent,
    ).not.toBe(before)
    await userEvent.click(facet.getByRole('button', { name: 'Voltar' }))
    await expect(
      within(body.getByRole('dialog', { name: 'Filtros' })).getByRole(
        'button',
        { name: /^Gênero.*Drama/ },
      ),
    ).toBeVisible()
  },
}
