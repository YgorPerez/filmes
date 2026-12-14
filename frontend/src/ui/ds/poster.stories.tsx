import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Poster } from './poster'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Poster',
  parameters: { axe: true, tapTargets: true },
  component: Poster,
  args: {
    title: 'O Fabuloso Destino de Amélie Poulain',
    className: 'w-[120px]',
  },
  decorators: [light],
} satisfies Meta<typeof Poster>

export default meta

type Story = StoryObj<typeof meta>

/** No poster: the title, set on the sunken tone. */
export const Missing: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Amélie/)).toBeVisible()
  },
}

/** An address that is not TMDB's, so the story never reaches the network. */
export const WithImage: Story = {
  args: { src: '/nao-existe.jpg', priority: true },
  play: async ({ canvasElement }) => {
    const img = canvasElement.querySelector('img')
    await expect(img?.getAttribute('fetchpriority')).toBe('high')
    await expect(img).not.toHaveAttribute('srcset')
  },
}

export const MissingDark: Story = { decorators: [dark] }

/** At the Feed's 64px, a long title wraps at word breaks from the top,
 * smaller with the box, never cut inside a word (#1105). */
export const MissingNarrow: Story = {
  args: {
    title: 'O Agente da U.N.C.L.E.: Noir essencial',
    className: 'w-16',
  },
  play: async ({ canvasElement }) => {
    const title = within(canvasElement).getByText(/U\.N\.C\.L\.E\./)
    await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth)
    const box = canvasElement
      .querySelector('.aspect-\\[2\\/3\\]')
      ?.getBoundingClientRect()
    await expect(
      title.getBoundingClientRect().top - (box?.top ?? 0),
    ).toBeLessThanOrEqual(10)
  },
}
