// The film page's actions (#473): nothing yet, a film she rated, and one
// she vetoed ("nunca mais") and marked to rewatch. A show's (#930): in a
// series' words, without Letterboxd.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmActions } from './film-actions'
import { FILM_ACTIONS } from './film-actions.copy'
import {
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  FILM_PAGE_VETOED,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'

const meta = {
  component: FilmActions,
  args: { film: FILM_PAGE_SAMPLE.id, viewer: FILM_PAGE_SAMPLE.viewer! },
} satisfies Meta<typeof FilmActions>

export default meta

type Story = StoryObj<typeof meta>

export const NothingYet: Story = {
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.rate }),
    ).toBeVisible()
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.veto }),
    ).toBeVisible()
    await expect(
      part.getByRole('radiogroup', { name: FILM_ACTIONS.side }),
    ).toBeVisible()
  },
}

export const Show: Story = {
  args: {
    film: SHOW_PAGE_SAMPLE.id,
    viewer: SHOW_PAGE_SAMPLE.viewer!,
    kind: 'show',
  },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('link', { name: FILM_ACTIONS.similar.show }),
    ).toBeVisible()
    await expect(
      part.queryByRole('link', { name: FILM_ACTIONS.letterboxd }),
    ).toBeNull()
  },
}

export const Rated: Story = {
  args: { viewer: FILM_PAGE_RATED.viewer! },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.change }),
    ).toBeVisible()
  },
}

export const Vetoed: Story = {
  args: { viewer: FILM_PAGE_VETOED.viewer! },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.unveto('nunca mais') }),
    ).toBeVisible()
  },
}
