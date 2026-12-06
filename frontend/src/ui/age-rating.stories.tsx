// The ClassInd badge (#561), each age in its official colour, with the
// age in words for the screen reader.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { AgeRating } from './age-rating'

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
