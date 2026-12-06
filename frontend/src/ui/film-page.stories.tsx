// The film page (#472): a film the Dono never rated, with her Nota
// prevista; one she rated, with her Veto and Declarado; the 404; and the
// engine that failed.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmScreen, UnknownFilm } from './film-page'
import { FILM_PAGE_RATED, FILM_PAGE_SAMPLE } from './film-page.fixture'

const meta = {
  component: FilmScreen,
  args: { page: FILM_PAGE_SAMPLE },
} satisfies Meta<typeof FilmScreen>

export default meta

type Story = StoryObj<typeof meta>

export const NotRated: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cais 2' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Helena Prado' }),
    ).toHaveAttribute('href', '/nome/Q9000001')
    await expect(page.getByText(/Nota prevista para você: 8,8/)).toBeVisible()
  },
}

export const Rated: Story = {
  args: { page: FILM_PAGE_RATED },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(/Sua nota: 10 de 10/)).toBeVisible()
    await expect(page.getByText(/Seu Veto: “nunca vê terror”/)).toBeVisible()
  },
}

export const AfterAnAction: Story = {
  args: { page: FILM_PAGE_RATED, notice: 'nota' },
}

export const WithoutViewer: Story = {
  args: { page: { ...FILM_PAGE_SAMPLE, viewer: null } },
}

export const Unavailable: Story = { args: { page: null } }

export const Unknown: Story = {
  render: () => <UnknownFilm />,
}
