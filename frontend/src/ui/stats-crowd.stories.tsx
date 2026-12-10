// Her Notas against IMDb's (#621).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CrowdSlip } from './stats-crowd'
import { FULL } from './stats.fixture'

const meta = {
  component: CrowdSlip,
  parameters: { layout: 'padded', axe: true },
  args: { crowd: FULL.stats.crowd, who: null },
} satisfies Meta<typeof CrowdSlip>

export default meta

type Story = StoryObj<typeof meta>

export const AboveAndBelow: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Mais abaixo do IMDb')).toBeVisible()
  },
}

export const OnlyAbove: Story = {
  args: { crowd: { ...FULL.stats.crowd, shareAbove: 1, mostBelow: [] } },
}
