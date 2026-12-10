// `/chegou` (#1176): what arrived by day, with the service and whose list
// it is on; the three empty pages (no Casa, no Serviços, nothing yet); the
// next page as the end nears the screen (#895); and the skeleton.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import { ArrivalsScreen, ArrivalsSkeleton } from './arrivals'
import { ARRIVALS } from './arrivals.copy'
import { ARRIVAL_ITEMS, ARRIVALS_PAGE, emptyArrivals } from './arrivals.fixture'
import { dark } from './ds/theme-decorators'
import { EXPLORE_TABS } from './explore-tabs.copy'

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
    // Explorar's head, with Chegou the tab it is on (#1478).
    await expect(
      page.getByRole('heading', { level: 1, name: EXPLORE_TABS.title }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: EXPLORE_TABS.arrivals }),
    ).toHaveAttribute('aria-current', 'page')
    // Two days, the newest first; the second film shares the first's day.
    await expect(
      page.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual(['28 de novembro de 2026', '21 de novembro de 2026'])
    await expect(page.getByText('Chegou na Max')).toBeVisible()
    // A service the list did not name.
    await expect(page.getByText(ARRIVALS.onSome)).toBeVisible()
    await expect(
      page.getByText('Está na lista de Teo · em Amigos do vôlei'),
    ).toBeVisible()
    await expect(
      page.getByText(new RegExp(ARRIVALS.attribution, 'u')),
    ).toBeVisible()
    await expect(page.getByText(ARRIVALS.on('Netflix'))).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Sal e Ferrugem' }),
    ).toHaveAttribute('href', '/filme/tt9000105')
    await expect(page.getByText(/em Amigos do vôlei/)).toBeVisible()
  },
}

export const ItemsDark: Story = { decorators: [dark] }

/** A Dono with one Casa: the row does not name it. */
export const OneHousehold: Story = {
  args: { page: { ...ARRIVALS_PAGE, households: 1 } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Está na lista da Casa')).toBeVisible()
    await expect(page.queryByText(/em Casa do Bruno/u)).toBeNull()
  },
}

export const NoHousehold: Story = {
  args: { page: emptyArrivals(0, 0) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: ARRIVALS.empty.noHousehold.action,
      }),
    ).toHaveAttribute('href', '/casas/nova')
    await expect(
      within(canvasElement).getByRole('heading', {
        name: ARRIVALS.empty.noHousehold.title,
      }),
    ).toBeVisible()
  },
}

export const NoServices: Story = {
  args: { page: emptyArrivals(1, 0) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(ARRIVALS.empty.noServices.title),
    ).toBeVisible()
    await expect(
      within(canvasElement).getByRole('link', {
        name: ARRIVALS.empty.noServices.action,
      }),
    ).toHaveAttribute('href', '/casas')
  },
}

export const NothingYet: Story = {
  args: { page: emptyArrivals(1, 1) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(ARRIVALS.empty.nothing.title),
    ).toBeVisible()
    await expect(
      within(canvasElement).getByRole('link', {
        name: ARRIVALS.empty.nothing.action,
      }),
    ).toHaveAttribute('href', '/explorar')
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

/** With a page to come and its end off the screen, the button asks for it,
 * and the list does not say it ended. */
export const MoreByHand: Story = {
  args: {
    page: { ...ARRIVALS_PAGE, next: 'x' },
    more: { more: fn(), loading: false, failed: false },
  },
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.click(
      page.getByRole('button', { name: ARRIVALS.pages.more }),
    )
    await expect(args.more?.more).toHaveBeenCalled()
    await expect(page.queryByText(new RegExp(ARRIVALS.end, 'u'))).toBeNull()
  },
}

/** While it loads: the same title over the page's shape. */
export const Loading: Story = {
  render: () => <ArrivalsSkeleton />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: EXPLORE_TABS.title }),
    ).toBeVisible()
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'true')
  },
}
