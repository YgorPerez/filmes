import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { Icon } from './icons'
import { dark } from './theme-decorators'

const meta = {
  title: 'Design system/Icon',
  parameters: { axe: true },
  component: Icon,
  args: { name: 'today' },
} satisfies Meta<typeof Icon>

export default meta

type Story = StoryObj<typeof meta>

/** Beside a word, hidden from the screen reader. */
export const Today: Story = {
  play: async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('svg')
    await expect(svg?.getAttribute('aria-hidden')).toBe('true')
  },
}

export const FilledStar: Story = { args: { name: 'star', filled: true } }

export const DarkExplore: Story = {
  args: { name: 'explore' },
  decorators: [dark],
}
