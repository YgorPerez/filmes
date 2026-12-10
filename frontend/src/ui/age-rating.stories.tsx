// The ClassInd badge (#561), each age in its official colour, with the
// age in words for the screen reader.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { AgeRating, FichaAgeRating } from './age-rating'

const meta = {
  component: AgeRating,
  args: { rating: '14' },
} satisfies Meta<typeof AgeRating>

export default meta

type Story = StoryObj<typeof meta>

export const Fourteen: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('img', {
        name: 'Classificação indicativa: 14 anos',
      }),
    ).toBeVisible()
  },
}

export const Free: Story = {
  args: { rating: 'L' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('img', { name: 'Livre' }),
    ).toBeVisible()
  },
}

export const Every: Story = {
  render: () => (
    <div className="flex gap-sm bg-surface p-lg">
      {(['L', '10', '12', '14', '16', '18'] as const).map((rating) => (
        <AgeRating key={rating} rating={rating} />
      ))}
    </div>
  ),
}

/** The Ficha's Classificação for a film with no ClassInd (#1222): another
 * country's rating on ClassInd's scale, and where it came from in words. */
export const ConvertedInFicha: Story = {
  render: () => (
    <FichaAgeRating
      details={{
        ageRating: null,
        convertedRating: {
          rating: '10',
          from: 'convertida do Medierådet Suitable for a general audience (Dinamarca)',
        },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('img', { name: 'Classificação indicativa: 10 anos' }),
    ).toBeVisible()
    // By its country only, never the foreign label (#1277).
    await expect(page.getByText('classificação da Dinamarca')).toBeVisible()
    await expect(page.queryByText(/Suitable/u)).toBeNull()
  },
}
