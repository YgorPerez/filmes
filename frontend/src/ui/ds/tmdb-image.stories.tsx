// A TMDB poster sized for its slot (#897). The story uses an address that
// is not TMDB's, so it never reaches the network: the image fails and the
// attributes are what is checked.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { TmdbImage } from './tmdb-image'

const meta = {
  component: TmdbImage,
  args: {
    src: '/nao-existe.jpg',
    kind: 'poster',
    sizes: '120px',
    alt: '',
    className: 'w-[120px] bg-surface-2',
  },
} satisfies Meta<typeof TmdbImage>

export default meta

type Story = StoryObj<typeof meta>

/** The poster's box is reserved before it loads (2:3), and it decodes off
 * the main thread. */
export const Poster: Story = {
  play: async ({ canvasElement }) => {
    const img = canvasElement.querySelector('img')
    await expect(img?.getAttribute('width')).toBe('342')
    await expect(img?.getAttribute('height')).toBe('513')
    await expect(img?.getAttribute('decoding')).toBe('async')
  },
}

/** The first poster on the screen: eager, and fetched first. */
export const FirstPoster: Story = {
  args: { load: 'priority' },
  play: async ({ canvasElement }) => {
    const img = canvasElement.querySelector('img')
    await expect(img?.getAttribute('fetchpriority')).toBe('high')
    await expect(img?.getAttribute('loading')).toBe('eager')
  },
}
