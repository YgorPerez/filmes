// A film's full sheet (#377): the public facts and "Por que", as a guest
// (her own lines) and as the Dono (everyone's); with where to watch it
// (#482); the backdrop and the Ficha técnica from the link's card (#573),
// and a film the Catálogo knows nothing more of.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ContentNotesLoader } from './content-notes-loader'
import { NOTES_SOME_YES } from './content-notes.fixture'
import { FilmSheet } from './film-sheet'
import { FILM_DETAILS } from './film-details.copy'
import { GUEST_DECK, OWNER_DECK } from './session-votes.fixture'
import { WITH_LOGOS } from './watch-providers.fixture'

const [film] = GUEST_DECK.films
if (!film) throw new Error('Expected a film in the fixture')
const named = {
  id: film.id,
  title: film.title,
  originalTitle: film.card?.originalTitle ?? null,
  poster: film.card?.poster ?? null,
  details: film.card?.details ?? null,
}

const meta = {
  component: FilmSheet,
  args: {
    film: named,
    sheet: film.sheet,
    people: GUEST_DECK.people,
    onClose: () => {},
  },
} satisfies Meta<typeof FilmSheet>

export default meta

type Story = StoryObj<typeof meta>

export const Guest: Story = {
  play: async ({ canvasElement }) => {
    const dialog = within(
      within(canvasElement.ownerDocument.body).getByRole('dialog'),
    )
    await expect(dialog.getByText('Por que pode ser para você')).toBeVisible()
    await expect(
      dialog.getByRole('heading', { name: FILM_DETAILS.heading }),
    ).toBeVisible()
    await expect(
      dialog.getByRole('img', { name: 'Classificação indicativa: 14 anos' }),
    ).toBeVisible()
  },
}

/** A film the Catálogo knows nothing more of: no backdrop, no Ficha. */
export const WithoutDetails: Story = {
  args: { film: { ...named, details: null } },
  play: async ({ canvasElement }) => {
    const dialog = within(
      within(canvasElement.ownerDocument.body).getByRole('dialog'),
    )
    await expect(
      dialog.queryByRole('heading', { name: FILM_DETAILS.heading }),
    ).toBeNull()
  },
}

export const Owner: Story = {
  args: {
    sheet: OWNER_DECK.films[0]?.sheet ?? null,
    people: OWNER_DECK.people,
  },
}

export const WithoutSheet: Story = { args: { sheet: null } }

/** On a page that loads the Notas de conteúdo (#639): the fold before
 * "Por que". */
export const WithContentNotes: Story = {
  decorators: [
    (Story) => (
      <ContentNotesLoader value={() => Promise.resolve(NOTES_SOME_YES)}>
        <Story />
      </ContentNotesLoader>
    ),
  ],
  play: async ({ canvasElement }) => {
    const dialog = within(
      within(canvasElement.ownerDocument.body).getByRole('dialog'),
    )
    await expect(dialog.getByText('Notas de conteúdo')).toBeVisible()
  },
}

export const WhereToWatch: Story = {
  args: { sheet: film.sheet && { ...film.sheet, watchProviders: WITH_LOGOS } },
}
