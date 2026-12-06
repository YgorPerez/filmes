// The Galeria's editorial shelves (#658): the row of links above the grid,
// plain and with one of them on.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { GalleryShelves } from './gallery-shelves'

const meta = {
  component: GalleryShelves,
  args: { search: {}, topRated: 250 },
} satisfies Meta<typeof GalleryShelves>

export default meta

type Story = StoryObj<typeof meta>

export const Plain: Story = {}

/** The address is on the Palma de Ouro: its link is the current one. */
export const OnAShelf: Story = {
  args: { search: { premio: 'Q179808' } },
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Prateleiras',
    })
    await expect(
      within(nav).getByRole('link', { name: 'Palma de Ouro' }),
    ).toHaveAttribute('aria-current', 'page')
  },
}
