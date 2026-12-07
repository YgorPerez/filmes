// The film's page as the Galeria's sheet (#990): the same view as
// `/filme/<id>`, over the grid; reading, read, and a film the Catálogo
// does not have. Then the view's own parts: the Ficha técnica and Onde
// assistir.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import {
  FILM_PAGE_BACKDROP,
  FILM_PAGE_SAMPLE,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'
import { FilmView, FilmViewSkeleton } from './film-view'
import { FilmViewDetails } from './film-view-details'
import { FilmViewSheet } from './film-view-sheet'
import { FilmViewWatch } from './film-view-watch'
import { FRIENDS_WATCHED } from './friends-watched.fixture'
import { NO_OFFER, WITH_LOGOS } from './watch-providers.fixture'

const meta = {
  component: FilmViewSheet,
  parameters: { tapTargets: true },
  args: {
    id: FILM_PAGE_BACKDROP.id,
    open: true,
    onClose: () => {},
    state: {
      status: 'ready',
      data: {
        page: FILM_PAGE_BACKDROP,
        friends: FRIENDS_WATCHED,
        providers: WITH_LOGOS,
      },
    },
  },
  decorators: [dark],
} satisfies Meta<typeof FilmViewSheet>

export default meta

type Story = StoryObj<typeof meta>

export const Sheet: Story = {
  play: async ({ canvasElement }) => {
    const sheet = within(canvasElement.ownerDocument.body).getByRole('dialog')
    await expect(
      within(sheet).getByRole('heading', { level: 2, name: 'Cais 2' }),
    ).toBeVisible()
    await expect(
      within(sheet).getByRole('link', { name: 'Abrir página' }),
    ).toHaveAttribute('href', '/filme/tt9016502')
  },
}

export const SheetLight: Story = { decorators: [light] }

export const SheetLoading: Story = { args: { state: { status: 'loading' } } }

export const SheetUnknown: Story = {
  args: {
    state: {
      status: 'ready',
      data: { page: 'unknown', friends: null, providers: null },
    },
  },
}

export const SheetShow: Story = {
  args: {
    id: SHOW_PAGE_SAMPLE.id,
    kind: 'show',
    state: {
      status: 'ready',
      data: { page: SHOW_PAGE_SAMPLE, friends: null, providers: NO_OFFER },
    },
  },
}

/** The view on its own, as the page has it, and its skeleton. */
export const View: Story = {
  render: () => <FilmView page={FILM_PAGE_SAMPLE} providers={NO_OFFER} />,
}

export const ViewLoading: Story = { render: () => <FilmViewSkeleton /> }

export const Details: Story = {
  render: () => <FilmViewDetails details={FILM_PAGE_SAMPLE.details} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Helena Prado' }),
    ).toHaveAttribute('href', '/nome/Q9000001')
  },
}

export const Watch: Story = {
  render: () => <FilmViewWatch providers={WITH_LOGOS} />,
  decorators: [light],
}
