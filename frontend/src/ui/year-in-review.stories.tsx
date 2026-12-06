// A Pessoa's Retrospectiva (#624): a full year, a thin one, an empty one,
// her own, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { YearInReviewScreen } from './year-in-review'
import { EMPTY_REVIEW, FULL_YEAR, THIN_YEAR } from './year-in-review.fixture'

const meta = {
  component: YearInReviewScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slug: 'bruno', own: false, year: 2025, page: FULL_YEAR },
} satisfies Meta<typeof YearInReviewScreen>

export default meta

type Story = StoryObj<typeof meta>

export const FullYear: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const marks = within(canvas.getByRole('region', { name: 'Marcos' }))
    await expect(marks.getByText('100º filme do ano')).toBeVisible()
  },
}

export const ThinYear: Story = { args: { slug: 'quim', page: THIN_YEAR } }

export const Empty: Story = { args: { slug: 'iara', page: EMPTY_REVIEW } }

export const Own: Story = { args: { own: true } }

export const Unavailable: Story = { args: { page: null } }
