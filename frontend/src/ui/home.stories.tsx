// The home: the counter, the latest Sessão and, while a step is pending,
// the setup guide.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Home } from './home'
import { HOME_DATA, setupOf } from './home.fixture'
import { SHELVES_DATA } from './shelves.fixture'

const meta = {
  component: Home,
  parameters: { layout: 'fullscreen' },
  args: { home: HOME_DATA },
} satisfies Meta<typeof Home>

export default meta

type Story = StoryObj<typeof meta>

export const SetUp: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('region', { name: 'Para começar' }),
    ).toBeNull()
  },
}

export const Guiding: Story = {
  args: { home: { ...HOME_DATA, latest: null, setup: setupOf({}, 4) } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('region', { name: 'Para começar' }),
    ).toBeVisible()
  },
}

/** Before her first Nota: the guide alone, one call to action, no
 * connector and no "Para contar" (#1109). */
export const FirstVisit: Story = {
  args: {
    home: { ...HOME_DATA, latest: null, setup: setupOf({}, 0) },
    toTell: '/sessoes?filtro=para-contar',
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('region', { name: 'Para começar' }),
    ).toBeVisible()
    await expect(page.queryByRole('link', { name: 'Pedir filme' })).toBeNull()
    await expect(page.queryByText('Conector no Claude')).toBeNull()
    await expect(page.queryByRole('link', { name: /Para contar/ })).toBeNull()
    await expect(
      page.getByRole('link', { name: 'Avaliar o que já vi' }),
    ).toBeVisible()
  },
}

export const HalfwayThroughTheGuide: Story = {
  args: {
    home: { ...HOME_DATA, latest: null, setup: setupOf({ taste: 'done' }, 10) },
  },
}

export const WithMoreOfToday: Story = {
  args: { toTell: '/sessoes?filtro=para-contar' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /Para contar/ }),
    ).toBeVisible()
  },
}

export const WithShelves: Story = {
  args: { shelves: Promise.resolve(SHELVES_DATA) },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('region', { name: 'Para você' }),
    ).toBeVisible()
  },
}

export const ShelvesLoading: Story = {
  args: { shelves: new Promise(() => {}) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toBeVisible()
  },
}
