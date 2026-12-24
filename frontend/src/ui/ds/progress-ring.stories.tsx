import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ProgressRing } from './progress-ring'

// How much of a list is done (#3194): nothing, one title of many, a part and the whole.

const RINGS = [
  { count: '0', share: 0 },
  { count: '1', share: 1 / 1654 },
  { count: '1.032', share: 0.62 },
  { count: '3', share: 1 },
]

export default {
  title: 'Design system/ProgressRing',
  component: ProgressRing,
  parameters: { axe: true },
} satisfies Meta<typeof ProgressRing>

/** The count is always there to read; an empty ring has no arc. */
export const Shares: StoryObj = {
  render: () => (
    <div className="flex flex-wrap gap-4 bg-canvas p-4">
      {RINGS.map(({ count, share }) => (
        <ProgressRing key={count} share={share}>
          {count}
        </ProgressRing>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('1.032')).toBeVisible()
    await expect(canvasElement.querySelectorAll('.progress-ring')).toHaveLength(
      3,
    )
  },
}
