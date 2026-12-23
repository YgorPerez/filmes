import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { HeroTrailer } from './hero-trailer'
import { dark } from './theme-decorators'

// The hero's trailer (#2971) over a picture. A story never plays YouTube, so this is the still moment it starts with;
// the whole hero is in Design system/Finder home.

const meta = {
  title: 'Design system/Hero trailer',
  component: HeroTrailer,
  args: {
    film: {
      id: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      trailer: 'https://www.youtube.com/watch?v=abcDEF123',
    },
    asked: false,
    failed: fn(),
    children: null,
  },
  decorators: [
    (Story) => (
      <div className="relative isolate h-80 bg-raised">
        <Story />
      </div>
    ),
    dark,
  ],
} satisfies Meta<typeof HeroTrailer>

export default meta

/** Nothing of YouTube is asked for while the picture stands still. */
export const Still: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const hero = within(canvasElement)
    await expect(hero.queryByTitle(/Trailer de/)).toBeNull()
    await expect(hero.queryByRole('button')).toBeNull()
  },
}
