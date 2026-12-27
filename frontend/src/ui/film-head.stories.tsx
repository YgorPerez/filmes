import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, waitFor, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FilmHead, FilmWatch } from './film-head'
import { FILM_PAGE, playable, SHOW_PAGE } from './screens/title-samples.fixture'

// The top of the title page (#2974): the art, the title, the facts, the two
// Notas, and Assistir under them.

const meta = {
  title: 'Title page/Head',
  component: FilmHead,
  decorators: [dark],
  args: { page: FILM_PAGE, heading: 'h1' },
} satisfies Meta<typeof FilmHead>
export default meta
type Story = StoryObj<typeof meta>

export const Film: Story = {}

/** No poster and no backdrop: nothing to open. */
export const ShowWithoutArt: Story = {
  args: { page: SHOW_PAGE, column: 'px-gutter' },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button', { name: /pôster/ })).toBeNull()
  },
}

/** On its page, the poster opens over the whole screen (#3495), and the
 * focus comes back to it. */
export const PosterFullScreen: Story = {
  args: { column: 'px-gutter' },
  play: async ({ canvas, userEvent }) => {
    const poster = canvas.getByRole('button', {
      name: 'Ampliar o pôster de O Farol de Areia',
    })
    await userEvent.click(poster)
    const dialog = await within(document.body).findByRole('dialog', {
      name: 'Pôster de O Farol de Areia',
    })
    await waitFor(() => expect(dialog).toBeVisible())
    // What Esc and the phone's Back give a native dialog.
    await fireEvent(dialog, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    await waitFor(() => expect(poster).toHaveFocus())
  },
}

/** An anime says Anime, and a series its seasons too (#3188). */
export const Anime: Story = {
  args: { page: { ...SHOW_PAGE, title: 'Pequenos Espíritos', anime: true } },
}

export const LongTitle: Story = {
  args: {
    page: {
      ...FILM_PAGE,
      title:
        'O Farol de Areia e a Longa Noite em que Ninguém na Vila Viu a Luz Apagar',
      originalTitle: 'The Sand Lighthouse',
      secondTitle: 'The Sand Lighthouse',
    },
  },
}

/** Once she rated it, the Nota prevista goes. */
export const Rated: Story = {
  args: {
    page: {
      ...FILM_PAGE,
      viewer: {
        ...FILM_PAGE.viewer!,
        rating: {
          id: 'n1',
          value: 9,
          text: '9',
          date: '2026-11-10',
          source: 'filmes',
          watch: null,
        },
      },
    },
  },
}

export const Watch: Story = {
  render: () => <FilmWatch page={playable(FILM_PAGE)} paged />,
}

/** Her Casa has no source for it. */
export const WatchWithoutSource: Story = {
  render: () => <FilmWatch page={FILM_PAGE} paged />,
}
