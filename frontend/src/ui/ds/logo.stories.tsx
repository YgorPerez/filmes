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
    <div className="flex flex-col items-start gap-5 text-fg">
      <Logo height={80} />
      <Logo variant="bar" height={24} />
      <div className="flex items-center gap-4">
        <Logo variant="mark" height={16} />
        <Logo variant="mark" height={32} />
        <Logo variant="mark" height={64} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const logos = within(canvasElement).getAllByRole('img', { name: 'Finder' })
    await expect(logos).toHaveLength(5)
    const [wordmark, bar] = logos.map((logo) => logo.getBoundingClientRect())
    await expect(wordmark.width).toBeLessThan(wordmark.height * 3)
    if (window.innerWidth < 400) await expect(bar.width).toBe(bar.height)
    else
      await expect(bar.width).toBeCloseTo(
        (bar.height * wordmark.width) / wordmark.height,
        0,
      )
  },
}

export const Dark: StoryObj<typeof meta> = { ...Light, decorators: [dark] }
