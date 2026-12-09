// `/chegou` (#1176): what arrived by day, with the service and whose list
// it is on; the three empty pages (no Casa, no Serviços, nothing yet); the
// next page as the end nears the screen (#895); and the skeleton.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { ArrivalsScreen, ArrivalsSkeleton } from './arrivals'
import { ARRIVALS } from './arrivals.copy'
import { ARRIVAL_ITEMS, ARRIVALS_PAGE, emptyArrivals } from './arrivals.fixture'
import { dark } from './ds/theme-decorators'

const meta = {
  component: ArrivalsScreen,
  parameters: { layout: 'fullscreen' },
  args: { page: ARRIVALS_PAGE },
} satisfies Meta<typeof ArrivalsScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Items: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: ARRIVALS.title }),
    ).toBeVisible()
    // Two days, the newest first; the second film shares the first's day.
    await expect(page.getAllByRole('heading', { level: 2 })).toHaveLength(2)
    await expect(page.getByText(ARRIVALS.on('Netflix'))).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Sal e Ferrugem' }),
    ).toHaveAttribute('href', '/filme/tt9000105')
    await expect(page.getByText(/em Amigos do vôlei/)).toBeVisible()
  },
}

export const ItemsDark: Story = { decorators: [dark] }

export const NoHousehold: Story = {
  args: { page: emptyArrivals(0, 0) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: ARRIVALS.empty.noHousehold.action,
      }),
    ).toHaveAttribute('href', '/casas/nova')
  },
}

export const NoServices: Story = {
  args: { page: emptyArrivals(1, 0) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(ARRIVALS.empty.noServices.title),
    ).toBeVisible()
  },
}

export const NothingYet: Story = {
  args: { page: emptyArrivals(1, 1) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(ARRIVALS.empty.nothing.title),
    ).toBeVisible()
  },
}

/** The list grows as it scrolls (#895). */
export const MorePages: Story = {
  render: function Paged() {
    const [all, setAll] = useState(false)
    return (
      <ArrivalsScreen
        page={{
          ...ARRIVALS_PAGE,
          items: all ? ARRIVAL_ITEMS : ARRIVAL_ITEMS.slice(0, 2),
          next: all ? null : 'x',
        }}
        more={{ more: () => setAll(true), loading: false, failed: false }}
      />
    )
  },
  // The end of two rows is on the screen: the next page comes on its own.
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('link', { name: 'O Farol de Areia' }),
    ).toBeVisible()
    await expect(
      page.queryByRole('button', { name: ARRIVALS.pages.more }),
    ).toBeNull()
  },
}

export const Loading: Story = { render: () => <ArrivalsSkeleton /> }
