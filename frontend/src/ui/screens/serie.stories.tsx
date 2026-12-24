import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { FilmScreen } from '../film-screen'
import { onScreen } from './screen.fixture'
import { withSimilar } from './similar.fixture'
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
  play: async ({ canvas, canvasElement, userEvent }) => {
    await expect(
      canvas.getByRole('button', { name: 'Assistir T1E2' }),
    ).toBeVisible()
    // The one velvet: every other button, the film's row included, is not.
    await expect(canvasElement.querySelectorAll('main .bg-brand')).toHaveLength(
      1,
    )
    // The one to play is the first card in view, its picture over its name.
    const [card] = canvas.getAllByRole('listitem').filter((item) => item.id)
    await expect(card).toHaveTextContent(/T1E2 · Episódio 2.*A seguir/)
    await expect(
      canvas.queryByRole('heading', { name: 'T1E1 · Episódio 1' }),
    ).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Ver o episódio anterior' }),
    )
    await expect(
      canvas.getByRole('heading', { name: 'T1E1 · Episódio 1' }),
    ).toBeVisible()
  },
}

/** A series' Parecidos, beside its Episódios. */
export const Parecidos: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar(SHOW_PAGE)],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Parecidos' }))
    await expect(
      canvas.getByRole('link', { name: 'Pedir série parecida com esta' }),
    ).toHaveAttribute('href', '/sessoes/nova?parecido=tt9000701&tipo=serie')
  },
}
