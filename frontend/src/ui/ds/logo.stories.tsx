import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Logo } from './logo'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Logo',
  component: Logo,
  parameters: { axe: true },
} satisfies Meta<typeof Logo>

export default meta

export const Light: StoryObj<typeof meta> = {
  decorators: [light],
  render: () => (
    <div className="flex flex-col items-start gap-5">
      <Logo height={80} />
      <div className="flex items-center gap-4">
        <Logo markOnly height={16} />
        <Logo markOnly height={32} />
        <Logo markOnly height={64} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const logos = within(canvasElement).getAllByRole('img', { name: 'Finder' })
    await expect(logos).toHaveLength(4)
    for (const logo of logos) await (logo as HTMLImageElement).decode()
  },
}

export const Dark: StoryObj<typeof meta> = { ...Light, decorators: [dark] }
