// The resolution queue: each film that waits, with TMDB's suggestions
// (poster and synopsis), the Catálogo search, the link and the reasons to
// take it out; and what the last decision did, with Desfazer.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import type { QueuePage } from '#/platform/imports'
import { QueueScreen } from './queue'
import { QUEUE } from './queue.copy'

const QUEUE_PAGE: QueuePage = {
  items: [
    {
      id: 'filme-perdido-2001-91d7fc73cdee',
      name: 'Filme Perdido',
      year: 2001,
      reason: 'nem o Wikidata nem o TMDB acharam o filme',
      people: ['quim', 'olga'],
      ratings: [],
      candidates: [],
    },
    {
      id: 'vento-norte-2020-e2bf439e1af6',
      name: 'Vento Norte',
      year: 2020,
      reason: 'o TMDB achou mais de um filme com esse título',
      people: ['quim'],
      ratings: [{ person: 'quim', rating: 7, source: 'Letterboxd' }],
      candidates: [
        {
          tmdb: '9102',
          title: 'Vento Norte',
          originalTitle: null,
          year: 2020,
          link: 'https://www.themoviedb.org/movie/9102',
          poster: null,
          overview:
            'Um faroleiro e a filha esperam o vento que traz o barco do irmão, que não volta há dez anos.',
          directors: ['Helena Prado'],
          runtime: 104,
          countries: ['BR'],
          language: null,
        },
        {
          tmdb: '9103',
          title: 'Vento Norte',
          originalTitle: 'Nordwind',
          year: 2020,
          link: 'https://www.themoviedb.org/movie/9103',
          poster: null,
          // Only a German synopsis: the page hides it (#274).
          overview: null,
          directors: ['Jonas Weber'],
          runtime: 88,
          countries: ['DE', 'DK'],
          language: 'de',
        },
      ],
    },
  ],
  names: { quim: 'Quim' },
  attributions: [
    {
      source: 'TMDB',
      text: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    },
  ],
}

const meta = {
  component: QueueScreen,
  args: { queue: QUEUE_PAGE },
} satisfies Meta<typeof QueueScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Nothing waits: nothing to ask TMDB again (#348). */
const nothingWaits = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.getByText(QUEUE.empty)).toBeTruthy()
  await expect(screen.queryByRole('form', { name: QUEUE.reprocess })).toBeNull()
  await expect(screen.queryByText(QUEUE.reprocessLead)).toBeNull()
}

const engineOff = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.getByRole('alert').textContent).toContain(
    QUEUE.unavailable,
  )
  await expect(screen.queryByRole('form')).toBeNull()
}

export const Waiting: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('region', { name: 'Vento Norte (2020)' }),
    ).toBeVisible()
    // With no suggestion, the search is open and asks the question (#1292).
    const lost = within(
      within(canvasElement).getByRole('region', {
        name: 'Filme Perdido (2001)',
      }),
    )
    await expect(lost.getByText(QUEUE.which)).toBeVisible()
    await expect(
      lost.getByRole('form', { name: 'Confirmar Filme Perdido (2001)' }),
    ).toBeVisible()
  },
}

/** Her own queue: "seu gosto", and the Nota her file gave (#932). */
export const Own: Story = {
  args: { viewer: 'quim' },
  play: async ({ canvasElement }) => {
    const wind = within(canvasElement).getByRole('region', {
      name: 'Vento Norte (2020)',
    })
    await expect(
      within(wind).getByText('Você deu 7 · do Letterboxd'),
    ).toBeVisible()
    await expect(
      within(wind).getByText('Conta no seu gosto quando você resolver.'),
    ).toBeVisible()
  },
}

export const Confirmed: Story = {
  args: {
    done: {
      notice: 'confirmado',
      item: 'vento-norte-2020-e2bf439e1af6',
      title: 'Vento Norte (2020)',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Desfazer a decisão sobre Vento Norte (2020)',
      }),
    ).toBeVisible()
  },
}

/** A film's card with the Catálogo search it asked for open. */
export const SearchedInCatalog: Story = {
  args: {
    search: {
      item: 'filme-perdido-2001-91d7fc73cdee',
      answer: {
        query: 'perdido',
        found: {
          query: 'perdido',
          films: [
            {
              id: 'tt9000303',
              title: 'O Filme Perdido',
              year: 2001,
              votes: 3000,
              rating: 7.1,
              directors: ['Ana Reis'],
              brTitle: null,
              originalTitle: null,
              exact: false,
            },
          ],
          people: [],
          genres: [],
          shows: [],
          series: [],
        },
      },
    },
  },
}

export const Refused: Story = { args: { refusal: 'filme' } }

export const Empty: Story = {
  args: { queue: { items: [], names: {}, attributions: [] } },
  play: async ({ canvasElement }) => {
    await nothingWaits(canvasElement)
  },
}

export const Unavailable: Story = {
  args: { queue: null },
  play: async ({ canvasElement }) => {
    await engineOff(canvasElement)
  },
}
