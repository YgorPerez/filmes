// The film page's actions (#473): nothing yet, a film she rated, and one
// she vetoed ("nunca mais") and marked to rewatch.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmActions } from './film-actions'
import { FILM_ACTIONS } from './film-actions.copy'
import {
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  FILM_PAGE_VETOED,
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
