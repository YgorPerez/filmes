// Explorar's head (#1478): the title and the Catálogo, Lançamentos and
// Chegou tabs; Chegou only with a Casa that has Serviços.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ExploreTabs } from './explore-tabs'

const meta = {
  component: ExploreTabs,
  parameters: { axe: true, tapTargets: true },
  args: { current: 'catalog', arrivals: true },
} satisfies Meta<typeof ExploreTabs>

export default meta

type Story = StoryObj<typeof meta>

/** The Catálogo on: its tab is the current page. */
export const Catalog: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Explorar' }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'Catálogo' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(page.getByRole('link', { name: 'Chegou' })).toHaveAttribute(
      'href',
      '/chegou',
    )
  },
}

/** No Casa with Serviços: no Chegou. */
export const NoArrivals: Story = {
  args: { current: 'releases', arrivals: false },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('link', { name: 'Chegou' })).toBeNull()
    await expect(
      page.getByRole('link', { name: 'Lançamentos' }),
    ).toHaveAttribute('aria-current', 'page')
  },
}
