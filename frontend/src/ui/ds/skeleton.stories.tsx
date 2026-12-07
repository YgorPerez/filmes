import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { Skeleton, SkeletonText } from './skeleton'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Skeleton',
  parameters: { axe: true },
  component: Skeleton,
  args: { className: 'h-11 w-40 rounded-md' },
  decorators: [light],
} satisfies Meta<typeof Skeleton>

export default meta

type Story = StoryObj<typeof meta>

/** Hidden from the screen reader: who waits says so in words. */
export const Block: Story = {
  play: async ({ canvasElement }) => {
    const block = canvasElement.querySelector('[aria-hidden="true"]')
    await expect(block).not.toBeNull()
  },
}

export const Lines: Story = {
  decorators: [dark],
  render: () => (
    <div className="text-body-m">
      <SkeletonText width="100%" />
      <SkeletonText width="92%" />
      <SkeletonText width="40%" />
    </div>
  ),
}
