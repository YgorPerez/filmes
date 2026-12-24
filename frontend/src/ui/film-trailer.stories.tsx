import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FilmTrailer } from './film-trailer'
import { FILM_PAGE } from './screens/title-samples.fixture'

// The trailer over a title page's still (#2948). A story never plays YouTube, so this is the still moment it starts
// with.

const meta = {
  title: 'Title page/Trailer',
  component: FilmTrailer,
  args: {
    page: {
      ...FILM_PAGE,
      trailer: 'https://www.youtube.com/watch?v=abcDEF123',
    },
    device: { memory: 8, saveData: false, reducedMotion: false },
  },
  decorators: [
    (Story) => (
      <div className="relative isolate h-80 bg-raised">
        <Story />
      </div>
    ),
    dark,
  ],
} satisfies Meta<typeof FilmTrailer>

export default meta

/** Nothing of YouTube is asked for while the still stands. */
export const Still: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTitle(/Trailer de/)).toBeNull()
  },
}
