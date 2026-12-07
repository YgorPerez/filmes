// Dar notas's live search (#923): the Catálogo combobox (#924), each film
// with her Nota; the one picked opens the 1–10 scale under the field. The story starts from what the
// page's `?buscar=` found, so it asks the server nothing.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import { RatingSearch } from './rating-search'
import { RATINGS } from './ratings.copy'

const FOUND: SearchAnswer = {
  query: 'casa',
  found: {
    query: 'casa',
    films: [
      {
        id: 'tt9000602',
        title: 'Casa Cheia',
        brTitle: null,
        originalTitle: null,
        year: 2021,
        votes: 1200,
        rating: 7.4,
        directors: ['Rui Tavares'],
        exact: true,
      },
      {
        id: 'tt9000603',
        title: 'The Empty House',
        brTitle: 'Casa Vazia',
        originalTitle: 'The Empty House',
        year: 2017,
        votes: 800,
        rating: 7.1,
        directors: ['Lia Couto'],
        exact: false,
      },
    ],
    people: [],
    genres: [],
    shows: [],
    series: [],
  },
}

/** The search with the draft held here, as Dar notas holds it. */
function Held({ rated }: { rated: Readonly<Record<string, number>> }) {
  const [pending, setPending] = useState<Record<string, number>>({})
  return (
    <RatingSearch
      initial={FOUND}
      rated={rated}
      pending={pending}
      onRate={(film, rating) =>
        setPending((all) => ({ ...all, [film.id]: rating }))
      }
    />
  )
}

const meta = {
  component: Held,
  args: { rated: { tt9000603: 9 } },
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

/** One film rated before, one to rate: a tap puts it in the draft. */
export const Found: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('option', { name: /^Casa Cheia/ }))
    const scale = canvas.getByRole('group', {
      name: RATINGS.scaleOf('Casa Cheia (2021)'),
    })
    await userEvent.click(within(scale).getByRole('button', { name: 'Nota 7' }))
    // The field takes the focus back, and its list says the Nota.
    await expect(
      await canvas.findByText(RATINGS.pendingRating(7), { exact: false }),
    ).toBeVisible()
  },
}

/** Nothing rated yet. */
export const NoneRated: Story = {
  args: { rated: {} },
}
