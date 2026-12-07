// The Cartaz's four icons.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { CartazIcon } from './billboard-icons'

const meta = {
  component: CartazIcon,
  args: { name: 'check', className: 'size-8' },
} satisfies Meta<typeof CartazIcon>

export default meta

type Story = StoryObj<typeof meta>

export const Check: Story = {}

export const Star: Story = { args: { name: 'star' } }

export const Expand: Story = { args: { name: 'expand' } }

export const Chevron: Story = { args: { name: 'chevron' } }
