// A film's tape: the poster, or the title when there is none.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmCover } from './film-cover'

const meta = {
  component: FilmCover,
  args: { poster: null, title: 'Cais 2', className: 'w-[120px]' },
} satisfies Meta<typeof FilmCover>

export default meta

type Story = StoryObj<typeof meta>

export const WithoutPoster: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Cais 2')).toBeVisible()
  },
}

/** Too narrow for the title: its initial. */
export const Small: Story = {
  args: { small: true, className: 'w-[48px]' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('C')).toBeVisible()
  },
}

/** A poster that fails to load falls back to the title. */
export const BrokenPoster: Story = {
  args: { poster: '/nao-existe.jpg' },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('Cais 2')).toBeVisible()
  },
}
