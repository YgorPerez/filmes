// A Pessoa's Estatísticas page (#620): many films, few Notas, nothing seen,
// her own, a year and a year without films (#621), the engine out, and
// her Séries de TV under "Séries" and "Tudo" (#629).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { StatsScreen } from './stats'
import {
  EMPTY,
  EMPTY_YEAR,
  FEW,
  FULL,
  ONLY_SHOWS,
  WITH_SHOWS,
  YEAR,
} from './stats.fixture'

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

export const Shows: Story = {
  args: { page: WITH_SHOWS, kind: 'shows' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const kinds = within(
      canvas.getByRole('navigation', { name: 'O que contar' }),
    )
    await expect(kinds.getByRole('link', { name: 'Séries' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(
      canvas.getByRole('region', { name: 'Séries mais vistas' }),
    ).toBeVisible()
  },
}

export const FilmsAndShows: Story = {
  args: { page: WITH_SHOWS, kind: 'all' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('879')).toBeVisible()
  },
}

export const OnlyShows: Story = {
  args: { slug: 'lia', page: ONLY_SHOWS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Séries' })).toHaveAttribute(
      'href',
      '/pessoas/lia/estatisticas?tipo=series',
    )
  },
}
