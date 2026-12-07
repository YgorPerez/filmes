// A Casa's Coleção (#656): the films it has on disc or as a file, with
// "Tirar", and the Catálogo search that puts one more in.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { HouseholdCollectionSection } from './household-collection'
import { COLLECTION_FILMS } from './household-collection.fixture'

const meta = {
  component: HouseholdCollectionSection,
  args: { household: 'casa-do-bruno', films: COLLECTION_FILMS },
} satisfies Meta<typeof HouseholdCollectionSection>

export default meta

type Story = StoryObj<typeof meta>

/** Folded by default (#938): its head says how many films it has, and a
 * tap opens it. */
const openFold = async (canvasElement: HTMLElement) => {
  await userEvent.click(
    within(canvasElement).getByRole('heading', { name: 'Coleção' }),
  )
}

export const Folded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('2 filmes')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Pôr na Coleção' }),
    ).not.toBeVisible()
  },
}

/** Two films, one on disc and one as a file. */
export const WithFilms: Story = {
  play: async ({ canvasElement }) => {
    await openFold(canvasElement)
    const canvas = within(canvasElement)
    const remove = canvas.getByRole('button', {
      name: 'Tirar Sal e Ferrugem da Coleção',
    })
    await expect(remove.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    )
    await expect(canvas.getByRole('radio', { name: /Em disco/ })).toBeChecked()
  },
}

export const Empty: Story = {
  args: { films: [] },
  play: async ({ canvasElement }) => {
    await openFold(canvasElement)
    await expect(
      within(canvasElement).getByText(
        'A Casa ainda não tem nenhum filme na Coleção.',
      ),
    ).toBeVisible()
  },
}

/** A film just went in. */
export const Added: Story = { args: { notice: 'posto' } }

/** The film picked is not in the Catálogo. */
export const Refused: Story = { args: { refusal: 'catalogo' } }

/** The Coleção did not open: no forms. */
export const Unavailable: Story = {
  args: { films: null },
  play: async ({ canvasElement }) => {
    await openFold(canvasElement)
    await expect(
      within(canvasElement).queryByRole('form'),
    ).not.toBeInTheDocument()
  },
}
