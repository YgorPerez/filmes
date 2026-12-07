// The Diário page (#593): the search that picks the film, the form of the
// one she picked, her entries, and what the last post did.
import type { FilmCard } from '@filmes/engine'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { expect, within } from 'storybook/test'
import { DiaryScreen } from './diary'
import { DIARY } from './diary.copy'

// The screen's own prop: the story leaves the server module alone.
type SearchAnswer = NonNullable<ComponentProps<typeof DiaryScreen>['search']>

const DIARY_PAGE = {
  total: 2,
  entries: [
    {
      id: '2026-11-20-1',
      film: 'tt9000101',
      title: 'O Farol de Areia',
      watched: '2026-11-18',
      rating: 9,
      rewatched: false,
      writeup: 'A última meia hora, no farol, vale a noite.',
      spoiler: false,
      visibility: 'public' as const,
    },
    {
      id: '2026-11-19-1',
      film: 'tt9000102',
      title: 'Maré Baixa',
      watched: null,
      rating: null,
      rewatched: true,
      writeup: 'A maré leva o irmão no fim.',
      spoiler: true,
      visibility: 'private' as const,
    },
  ],
}

const SEARCH: SearchAnswer = {
  query: 'farol',
  found: {
    query: 'farol',
    films: [
      {
        id: 'tt9000101',
        title: 'O Farol de Areia',
        year: 2012,
        votes: 2400,
        rating: 7.6,
        directors: ['Helena Prado'],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
    ],
    people: [],
    genres: [],
    series: [],
    shows: [],
  },
}

const CARD: FilmCard = {
  id: 'tt9000101',
  title: 'O Farol de Areia',
  originalTitle: null,
  kind: 'film',
  year: 2012,
  endYear: null,
  seasons: null,
  runtime: 104,
  directors: ['Helena Prado'],
  poster: null,
  synopsis: null,
  attributions: [],
}

const meta = {
  component: DiaryScreen,
  args: { diary: DIARY_PAGE, search: null, picked: null },
} satisfies Meta<typeof DiaryScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Diary: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: DIARY.title,
      }),
    ).toBeVisible()
  },
}

/** A search, each film with Registrar. */
export const Searched: Story = { args: { search: SEARCH } }

/** The film she picked, its form open, after a registered one. */
export const Registering: Story = {
  args: { picked: CARD, notice: 'registrado' },
}

/** The film she picked holds a Nota a told Session gave: the Session by
 * its day, never its id (#973). */
export const RegisteringRated: Story = {
  args: {
    picked: CARD,
    current: {
      rating: 8,
      source: 'Feedback da Sessão 2026-11-20',
      date: '2026-11-20',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/da Sessão de sex, 20 nov/),
    ).toBeVisible()
  },
}

/** A refused post. */
export const Refused: Story = { args: { picked: CARD, refusal: 'pedido' } }

/** No engine here. */
export const Unavailable: Story = { args: { diary: null } }
