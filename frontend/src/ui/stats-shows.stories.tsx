// Her Séries de TV in the Estatísticas (#629): all time, a year month by
// month, and a year without episodes.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ShowsSections } from './stats-shows'
import { BRUNO_SHOWS, BRUNO_SHOWS_2025, NO_SHOWS } from './stats.fixture'

const meta = {
  component: ShowsSections,
  parameters: { layout: 'padded', axe: true },
  args: { shows: BRUNO_SHOWS, year: null },
} satisfies Meta<typeof ShowsSections>

export default meta

type Story = StoryObj<typeof meta>

export const AllTime: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('64')).toBeVisible()
    await expect(
      canvas.getByRole('heading', { name: 'Episódios por ano' }),
    ).toBeVisible()
    await expect(canvas.getByText('Vila Serena (2019–2022)')).toBeVisible()
    await expect(canvas.getByText('Estação Norte (2015–)')).toBeVisible()
  },
}

export const AYear: Story = {
  args: { shows: BRUNO_SHOWS_2025, year: 2025 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Episódios por mês' }),
    ).toBeVisible()
    await expect(canvas.getByText('1 série começada em 2025.')).toBeVisible()
  },
}

export const Nothing: Story = { args: { shows: NO_SHOWS, year: 2023 } }
