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

export const ViewTmdbCollection: Story = {
  render: () => (
    <FilmView
      page={{
        ...FILM_PAGE_SAMPLE,
        series: [],
        tmdbCollection: {
          name: 'Trilogia do Cais',
          films: [
            { id: 'tt9016501', title: 'Cais', year: 2010 },
            { id: 'tt9016503', title: 'Cais 3', year: 2014 },
          ],
        },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const collection = within(canvasElement).getByRole('region', {
      name: 'Da coleção Trilogia do Cais',
    })
    const links = within(collection).getAllByRole('link')
    await expect(links.map((link) => link.textContent)).toEqual([
      'Cais (2010)',
      'Cais 3 (2014)',
    ])
    await expect(links[0]).toHaveAttribute('href', '/filme/tt9016501')
  },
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

/** A crew row of three names at a phone's width (#1369): the commas
 * read "A, B, C", and the row wraps between names, never inside one. */
export const DetailsThreeNamesPhone: Story = {
  render: () => (
    <div className="w-[358px]">
      <FilmViewDetails
        details={{
          ...FILM_PAGE_SAMPLE.details,
          crew: {
            ...FILM_PAGE_SAMPLE.details.crew,
            writer: [
              { id: 'Q900031', name: 'Mariana Albuquerque Seixas' },
              { id: 'Q900032', name: 'Tomás Lira Vasconcelos' },
              { id: 'Q900033', name: 'Joana Vento Carvalhal' },
            ],
          },
        }}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const first = page.getByRole('link', { name: 'Mariana Albuquerque Seixas' })
    const last = page.getByRole('link', { name: 'Joana Vento Carvalhal' })
    await expect(first.closest('dd')).toHaveTextContent(
      'Mariana Albuquerque Seixas, Tomás Lira Vasconcelos, Joana Vento Carvalhal',
    )
    // The row wrapped, and it wrapped between names.
    await expect(last.getBoundingClientRect().top).toBeGreaterThan(
      first.getBoundingClientRect().top,
    )
  },
}

/** A film with only another country's rating (#1369): the header and the
 * Ficha say the age and the country in words, not ClassInd's seal
 * (#1422). */
export const ViewForeignRating: Story = {
  render: () => (
    <FilmView
      page={{
        ...FILM_PAGE_SAMPLE,
        details: {
          ...FILM_PAGE_SAMPLE.details,
          ageRating: null,
          ageRatingSource: null,
          convertedRating: {
            rating: '12',
            from: 'convertida do FSK 12 (Alemanha)',
          },
        },
      }}
      providers={NO_OFFER}
    />
  ),
  play: async ({ canvasElement }) => {
    const header = within(canvasElement.querySelector('header')!)
    await expect(header.getByText('12 (Alemanha)')).toBeVisible()
    await expect(header.queryByRole('img')).toBeNull()
    const ficha = within(canvasElement.querySelector('#ficha')!)
    await expect(ficha.getByText('12 (Alemanha)')).toBeVisible()
    await expect(
      ficha.queryByRole('img', { name: /Classificação/u }),
    ).toBeNull()
  },
}

export const Watch: Story = {
  render: () => <FilmViewWatch providers={WITH_LOGOS} />,
  decorators: [light],
}
