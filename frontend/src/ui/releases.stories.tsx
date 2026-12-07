// The Lançamentos page (#641): Nos cinemas and Chegando by week, then by
// Nota prevista; empty; and without TMDB.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Releases } from './releases'
import {
  RELEASES_BOTH,
  RELEASES_EMPTY,
  RELEASES_NO_KEY,
} from './releases.fixture'

const meta = {
  component: Releases,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  args: { page: RELEASES_BOTH, order: 'data' },
} satisfies Meta<typeof Releases>

export default meta

type Story = StoryObj<typeof meta>

export const BothSections: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('region', { name: 'Nos cinemas' }),
    ).toBeVisible()
    await expect(canvas.getByRole('region', { name: 'Chegando' })).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: /Pequenos Milagres/ }),
    ).toHaveAttribute('href', '/filme/tt9000601')
  },
}

export const ByPredicted: Story = {
  args: {
    order: 'nota',
    page: {
      ...RELEASES_BOTH,
      items: RELEASES_BOTH.items.toSorted(
        (a, b) => (b.predicted ?? -1) - (a.predicted ?? -1),
      ),
    },
  },
}

export const Empty: Story = {
  args: { page: RELEASES_EMPTY },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Nada nos cinemas agora.'),
    ).toBeVisible()
  },
}

export const WithoutKey: Story = {
  args: { page: RELEASES_NO_KEY },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}
