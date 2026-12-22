import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { EstimateBar } from './estimate-bar'
import { dark, light } from './ds/theme-decorators'

// How far a page that opens, or a player that prepares, has gone: under the words that say it.

const meta = {
  title: 'Design system/EstimateBar',
  component: EstimateBar,
  args: { estimate: '≈40%' },
  parameters: { axe: true },
  decorators: [light],
} satisfies Meta<typeof EstimateBar>

export default meta
type Story = StoryObj<typeof meta>

/** A bar the column's width up to 384px, never a dot. */
export const Light: Story = {
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement).getByRole('progressbar', { name: '≈40%' })
    await expect(bar.getBoundingClientRect().width).toBeGreaterThan(200)
  },
}

export const Dark: Story = { decorators: [dark] }
