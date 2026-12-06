// The Retrospectiva's share image (#628): the card the server turns into a
// PNG, as a phone's story and as the link's preview, with her highest Notas,
// without Notas (the first and the last film) and without posters.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PUBLIC_FULL_YEAR } from './public-stats.fixture'
import { YearInReviewCard } from './year-in-review-card'

const { review, covers } = PUBLIC_FULL_YEAR

const meta = {
  component: YearInReviewCard,
  parameters: { axe: true },
  args: {
    review,
    format: 'story',
    posters: covers,
    address: 'cinema.temestudo.cloud/u/bruno/retrospectiva/2025',
  },
  decorators: [
    (Story) => (
      <div className="max-w-[480px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof YearInReviewCard>

export default meta

type Story = StoryObj<typeof meta>

export const PhoneStory: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('img', { name: /^Retrospectiva de 2025 de Bruno/ }),
    ).toHaveAttribute('width', '1080')
  },
}

export const LinkPreview: Story = {
  args: { format: 'og' },
  decorators: [
    (Story) => (
      <div className="max-w-[600px]">
        <Story />
      </div>
    ),
  ],
}

export const WithoutNotas: Story = {
  args: { review: { ...review, top: [] } },
}

export const WithoutPosters: Story = { args: { posters: {} } }
