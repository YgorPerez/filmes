// The film page's actions (#473): nothing yet, a film she rated, and one
// she vetoed ("nunca mais") and marked to rewatch. A show's (#930): in a
// series' words, without Letterboxd. The first button (#970): "Quero ver"
// on a film she has not met, a new Sessão on one she wants, the Diário on
// one she saw; and the Nota in one tap.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmActions, FilmLead } from './film-actions'
import { FILM_ACTIONS } from './film-actions.copy'
import {
  FILM_PAGE_ON_MY_LIST,
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  FILM_PAGE_UNSEEN,
  FILM_PAGE_VETOED,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'
import { RATING_SCALE } from './rating-scale.copy'

const meta = {
  component: FilmActions,
  args: { film: FILM_PAGE_UNSEEN.id, viewer: FILM_PAGE_UNSEEN.viewer! },
  // Each number of the scale, each button and link a finger can hit (#970).
  parameters: { tapTargets: true },
  render: (args) => (
    <div className="flex flex-col gap-lg">
      <FilmLead {...args} />
      <FilmActions {...args} />
    </div>
  ),
} satisfies Meta<typeof FilmActions>

export default meta

type Story = StoryObj<typeof meta>

export const NothingYet: Story = {
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.want }),
    ).toBeVisible()
    await expect(
      part.getByRole('button', { name: RATING_SCALE.option(8) }),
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

/** On a list of hers (her own): the new Sessão first, and "Tirar da
 * minha lista". */
export const OnMyList: Story = {
  args: { viewer: FILM_PAGE_ON_MY_LIST.viewer! },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('link', { name: FILM_ACTIONS.similar.film }),
    ).toBeVisible()
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.unwant }),
    ).toBeVisible()
  },
}

/** On a list only an import has: the new Sessão first, nothing to take
 * off here. */
export const OnImportedList: Story = {
  args: { viewer: FILM_PAGE_SAMPLE.viewer! },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', {
        name: FILM_ACTIONS.unwant,
      }),
    ).toBeNull()
  },
}

export const Rated: Story = {
  args: { viewer: FILM_PAGE_RATED.viewer! },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('link', { name: FILM_ACTIONS.logDiary }),
    ).toBeVisible()
    await expect(
      part.getByRole('button', { name: RATING_SCALE.option(10) }),
    ).toHaveAttribute('aria-pressed', 'true')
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
