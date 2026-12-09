// A Nota on the orange disc.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { RatingDisc } from './person-marks'

const meta = {
  parameters: { layout: 'padded' },
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const Ratings: Story = {
  render: () => (
    <div className="flex gap-sm">
      <RatingDisc>{3}</RatingDisc>
      <RatingDisc>{8}</RatingDisc>
      <RatingDisc>{10}</RatingDisc>
    </div>
  ),
}
