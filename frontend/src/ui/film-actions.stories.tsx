// The film page's actions (#473), redesigned for the phone (#990): the
// first button by what she did with the film (#970: "Quero ver" on one she
// has not met, a new Sessão on one she wants, the Diário on one she saw),
// the one-tap actions two by two, and the Nota in one tap. A show's (#930)
// in a series' words. Then what takes typing, and the film elsewhere.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import {
  FilmActions,
  FilmActionStatus,
  FilmLinks,
  FilmTaste,
} from './film-actions'
import { FILM_ACTIONS } from './film-actions.copy'
import { dark, light } from './ds/theme-decorators'
import {
  FILM_PAGE_ON_MY_LIST,
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  FILM_PAGE_UNSEEN,
  FILM_PAGE_VETOED,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'

const meta = {
  component: FilmActions,
  args: { film: FILM_PAGE_UNSEEN.id, viewer: FILM_PAGE_UNSEEN.viewer! },
  // Each number of the scale, each button and link a finger can hit.
  parameters: { tapTargets: true, axe: true },
  decorators: [light],
} satisfies Meta<typeof FilmActions>

export default meta

type Story = StoryObj<typeof meta>

export const NothingYet: Story = {
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.want }),
    ).toBeVisible()
    await expect(part.getByRole('button', { name: 'Nota 7' })).toHaveAttribute(
      'type',
      'submit',
    )
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.veto }),
    ).toBeVisible()
  },
}

export const NothingYetDark: Story = { decorators: [dark] }

export const OnHerList: Story = {
  args: { film: FILM_PAGE_ON_MY_LIST.id, viewer: FILM_PAGE_ON_MY_LIST.viewer! },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: FILM_ACTIONS.unwant }),
    ).toBeVisible()
  },
}

export const Rated: Story = {
  args: { film: FILM_PAGE_RATED.id, viewer: FILM_PAGE_RATED.viewer! },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('link', { name: FILM_ACTIONS.logDiary }),
    ).toBeVisible()
    await expect(part.getByRole('button', { name: 'Nota 10' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Her Nota and its day once, the scale's name (#1087).
    await expect(
      part.getByRole('group', {
        name: FILM_ACTIONS.ratingNow('10', '1 jun 2025'),
      }),
    ).toBeVisible()
    await expect(part.getAllByText(/Sua nota/)).toHaveLength(1)
  },
}

export const Vetoed: Story = {
  args: { film: FILM_PAGE_VETOED.id, viewer: FILM_PAGE_VETOED.viewer! },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: FILM_ACTIONS.unveto('nunca mais'),
      }),
    ).toBeVisible()
  },
}

export const Show: Story = {
  args: {
    film: SHOW_PAGE_SAMPLE.id,
    viewer: SHOW_PAGE_SAMPLE.viewer!,
    kind: 'show',
  },
}

/** What the last form did, under the buttons. */
export const AfterAnAction: Story = {
  args: {
    film: FILM_PAGE_SAMPLE.id,
    viewer: FILM_PAGE_SAMPLE.viewer!,
    status: <FilmActionStatus notice="nota" />,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      FILM_ACTIONS.notices.nota,
    )
  },
}

export const Refused: Story = {
  args: {
    film: FILM_PAGE_SAMPLE.id,
    viewer: FILM_PAGE_SAMPLE.viewer!,
    status: <FilmActionStatus refusal="indisponivel" />,
  },
  decorators: [dark],
}

/** What takes typing, and the film elsewhere. */
export const Taste: Story = {
  render: (args) => (
    <div className="flex flex-col gap-8">
      <FilmTaste film={args.film} viewer={args.viewer} />
      <FilmLinks film={args.film} trailer={FILM_PAGE_SAMPLE.trailer} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('textbox', { name: /O que você acha deste filme/ }),
    ).toBeVisible()
    await expect(
      part.getByRole('radiogroup', { name: FILM_ACTIONS.side }),
    ).toBeVisible()
    await expect(
      part.getByRole('link', { name: /Abrir no Letterboxd/ }),
    ).toHaveAttribute('href', 'https://letterboxd.com/imdb/tt9016502/')
  },
}

export const TasteDark: Story = { ...Taste, decorators: [dark] }
