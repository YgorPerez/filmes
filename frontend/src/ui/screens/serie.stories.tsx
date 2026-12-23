import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { FilmScreen } from '../film-screen'
import { onScreen } from './screen.fixture'
import { playable, SHOW_PAGE } from './title-samples.fixture'

// `/serie/$id`, a Série de TV's page (#529): the film's page with its
// seasons and her place in them.

export default {
  title: 'Screens/Serie',
  component: FilmScreen,
  ...onScreen('/serie/tt9000701'),
  args: {
    page: SHOW_PAGE,
    view: null,
    address: 'https://finder.temestudo.cloud/serie/tt9000701',
  },
} satisfies Meta<typeof FilmScreen>

export const Web: StoryObj<typeof FilmScreen> = {}

/** A series her Casa plays: the header's play action has the velvet. */
export const ComFonte: StoryObj<typeof FilmScreen> = {
  args: {
    page: playable(SHOW_PAGE),
    view: {
      id: SHOW_PAGE.id,
      about: { imdbUrl: SHOW_PAGE.imdbUrl },
      viewerProgress: { watched: ['tt9000711'], next: 'T1E2' },
    },
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(
      canvas.getByRole('button', { name: 'Assistir T1E2' }),
    ).toBeVisible()
    // The one velvet: every other button, the film's row included, is not.
    await expect(canvasElement.querySelectorAll('main .bg-brand')).toHaveLength(
      1,
    )
    // An episode's still sits beside its title, on the phone too.
    const title = canvas.getByRole('heading', { name: 'T1E2 · Episódio 2' })
    const still = title.parentElement!.previousElementSibling!
    await expect(still.getBoundingClientRect().right).toBeLessThan(
      title.getBoundingClientRect().left,
    )
  },
}
