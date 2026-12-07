// A Pessoa's Retrospectiva (#624): a full year, a thin one, an empty one,
// her own, the engine out, her Séries de TV of the year (#629), and a year
// not offered yet (#927).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { YearInReviewScreen } from './year-in-review'
import {
  EMPTY_REVIEW,
  FULL_YEAR,
  SHOWS_ONLY_YEAR,
  THIN_YEAR,
} from './year-in-review.fixture'

const meta = {
  component: YearInReviewScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slug: 'bruno', own: false, year: 2025, page: FULL_YEAR },
} satisfies Meta<typeof YearInReviewScreen>

export default meta

type Story = StoryObj<typeof meta>

export const FullYear: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const marks = within(canvas.getByRole('region', { name: 'Marcos' }))
    await expect(marks.getByText('100º filme do ano')).toBeVisible()
  },
}

export const ThinYear: Story = { args: { slug: 'quim', page: THIN_YEAR } }

export const Empty: Story = { args: { slug: 'iara', page: EMPTY_REVIEW } }

export const Own: Story = { args: { own: true } }

export const Unavailable: Story = { args: { page: null } }

export const Shows: Story = {
  args: { kind: 'shows' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const shows = within(canvas.getByRole('region', { name: 'Séries do ano' }))
    await expect(shows.getByText('22 episódios de 2 séries.')).toBeVisible()
  },
}

export const FilmsAndShows: Story = { args: { kind: 'all' } }

export const OnlyShowsAsFilms: Story = {
  args: { slug: 'lia', page: SHOWS_ONLY_YEAR },
}

export const NotOfferedYet: Story = {
  args: { own: true, year: 2026, page: { name: 'Bruno', soon: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Ainda pouco em 2026' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Ver as Estatísticas de 2026 →' }),
    ).toBeVisible()
  },
}
