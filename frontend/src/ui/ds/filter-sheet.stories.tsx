// The full-screen filter sheet with three-state chips and a live count
// (#986, map #985).
import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { FilterSheet } from './filter-sheet'
import { EMPTY_FILTERS, type FilterState } from './filter-state'
import { filterSample, SAMPLE_GROUPS } from './sample-films'
import { dark, light } from './theme-frame'

const meta = {
  title: 'Design system/Filter sheet',
  parameters: { axe: true, tapTargets: true },
  component: FilterSheet,
  args: {
    open: true,
    onClose: fn(),
    groups: SAMPLE_GROUPS,
    filters: { genre: { Drama: 'include', Terror: 'exclude' } },
    onChange: fn(),
    resultCount: 1284,
    onApply: fn(),
  },
  decorators: [light],
} satisfies Meta<typeof FilterSheet>

export default meta

type Story = StoryObj<typeof meta>

export const WithFilters: Story = {}

/** While the count is on its way, its skeleton holds the button. */
export const Counting: Story = { args: { resultCount: null } }

export const NothingLeft: Story = {
  args: { resultCount: 0 },
  play: async () => {
    const sheet = within(document.body).getByRole('dialog', { name: 'Filtros' })
    await expect(
      within(sheet).getByRole('button', {
        name: 'Nenhum filme com esses filtros',
      }),
    ).toBeDisabled()
  },
}

function Live() {
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  return (
    <FilterSheet
      open
      onClose={() => {}}
      groups={SAMPLE_GROUPS}
      filters={filters}
      onChange={setFilters}
      resultCount={filterSample(filters).length}
      onApply={() => {}}
    />
  )
}

/** Including and excluding change the count at once; Limpar tudo empties it. */
export const LiveCount: Story = {
  decorators: [dark],
  render: () => <Live />,
  play: async () => {
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await expect(
      sheet.getByRole('button', { name: 'Ver 15 filmes' }),
    ).toBeVisible()
    await userEvent.click(sheet.getByRole('button', { name: /^Drama/ }))
    await expect(
      sheet.getByRole('button', { name: 'Ver 10 filmes' }),
    ).toBeVisible()
    await userEvent.click(sheet.getByRole('button', { name: /^Terror/ }))
    await userEvent.click(sheet.getByRole('button', { name: /^Terror/ }))
    await expect(
      sheet.getByRole('button', { name: 'Ver 9 filmes' }),
    ).toBeVisible()
    await userEvent.click(sheet.getByRole('button', { name: 'Limpar tudo' }))
    await expect(
      sheet.getByRole('button', { name: 'Ver 15 filmes' }),
    ).toBeVisible()
  },
}
