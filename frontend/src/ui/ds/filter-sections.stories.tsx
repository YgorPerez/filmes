import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { TriChip } from './chip'
import { FilterSections } from './filter-sections'
import { dark, light, SAMPLE_GROUPS } from './theme-decorators'

// Filtros' first screen (#2969) without the frame around it: Rápidos, the main facets as chips and Mais filtros.

const meta = {
  title: 'Design system/Filter sections',
  parameters: { axe: true, tapTargets: true },
  component: FilterSections,
  args: {
    groups: SAMPLE_GROUPS,
    filters: { genre: { Drama: 'include' } },
    onChange: fn(),
    onAll: fn(),
    children: <p className="text-body-m">País, Idioma, Duração</p>,
  },
  decorators: [light],
} satisfies Meta<typeof FilterSections>

export default meta

type Story = StoryObj<typeof meta>

/** Every section, with what is on counted beside Mais filtros. */
export const Sections: Story = {
  args: {
    quick: <TriChip label="Drama" state="include" onCycle={fn()} />,
    more: 2,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('region', { name: 'Rápidos' })).toBeVisible()
    await expect(
      canvas.getByRole('heading', { name: 'Mais filtros 2 ligados' }),
    ).toBeVisible()
  },
}

/** A list with no quick filters starts at the first facet. */
export const WithoutQuick: Story = {
  decorators: [dark],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('region', { name: 'Rápidos' }),
    ).toBeNull()
  },
}
