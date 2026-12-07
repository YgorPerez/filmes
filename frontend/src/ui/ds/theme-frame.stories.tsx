import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ThemeFrame } from './theme-frame'

const meta = {
  title: 'Design system/Theme frame',
  parameters: { axe: true },
  component: ThemeFrame,
  args: { theme: 'dark', children: 'A sala escura' },
} satisfies Meta<typeof ThemeFrame>

export default meta

type Story = StoryObj<typeof meta>

export const Dark: Story = {
  play: async ({ canvasElement }) => {
    const frame = within(canvasElement).getByText('A sala escura')
    await expect(frame.getAttribute('data-theme')).toBe('dark')
  },
}

export const Light: Story = { args: { theme: 'light', children: 'O foyer' } }
