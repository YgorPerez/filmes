// A film's tape on the Link da Sessão: the poster, or the title without
// one.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmCover } from './film-cover'

const meta = {
  component: FilmCover,
  args: {
    poster: null,
    title: 'Um Sonho de Liberdade',
    sizes: '120px',
    className: 'w-[120px]',
  },
} satisfies Meta<typeof FilmCover>

export default meta

type Story = StoryObj<typeof meta>

export const WithTitle: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Um Sonho de Liberdade'),
    ).toBeVisible()
  },
}

/** Too narrow for the title: its initial. */
export const Small: Story = {
  args: { small: true, className: 'w-[48px]' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('U')).toBeVisible()
  },
}

/** A poster that does not load: the title on the cover. */
export const BrokenPoster: Story = {
  args: { poster: '/nao-existe.jpg', title: 'Vento Norte' },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Vento Norte'),
    ).toBeVisible()
  },
}
