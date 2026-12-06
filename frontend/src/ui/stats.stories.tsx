// A Pessoa's Estatísticas page (#620): many films, few Notas, nothing seen,
// her own, a year and a year without films (#621), and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { StatsScreen } from './stats'
import { EMPTY, EMPTY_YEAR, FEW, FULL, YEAR } from './stats.fixture'

const meta = {
  component: StatsScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slug: 'bruno', own: false, page: FULL },
} satisfies Meta<typeof StatsScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Full: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('412')).toBeVisible()
    const genres = within(canvas.getByRole('region', { name: 'Gêneros' }))
    await userEvent.click(genres.getByRole('button', { name: 'Maior nota' }))
    await expect(genres.getByText('Documentário')).toBeVisible()
  },
}

export const AYear: Story = { args: { page: YEAR } }

export const AYearWithoutFilms: Story = { args: { page: EMPTY_YEAR } }

export const FewNotas: Story = { args: { slug: 'quim', page: FEW } }

export const Empty: Story = { args: { slug: 'iara', page: EMPTY } }

export const Own: Story = { args: { own: true } }

export const Unavailable: Story = { args: { page: null } }
