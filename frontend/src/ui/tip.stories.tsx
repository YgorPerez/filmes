// The Dica (#1179): each of the three steps, the film that came out, and
// the two ways no film does.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { TipScreen } from './tip'
import {
  TIP_DONE,
  TIP_FILM,
  TIP_MOOD,
  TIP_NONE,
  TIP_START,
  TIP_WHERE,
} from './tip.fixture'

const meta = {
  component: TipScreen,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  args: { page: TIP_START },
} satisfies Meta<typeof TipScreen>

export default meta

type Story = StoryObj<typeof meta>

export const FilmOrShow: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Série' }),
    ).toHaveAttribute('href', '/dica?tipo=serie')
  },
}

export const Mood: Story = { args: { page: TIP_MOOD } }

export const Where: Story = { args: { page: TIP_WHERE } }

export const Film: Story = {
  args: { page: TIP_FILM },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Outra' })).toBeVisible()
    await expect(
      canvas.getByText('Porque você gosta de Helena Prado'),
    ).toBeVisible()
  },
}

export const NoFilm: Story = { args: { page: TIP_NONE } }

export const AllGiven: Story = { args: { page: TIP_DONE } }
