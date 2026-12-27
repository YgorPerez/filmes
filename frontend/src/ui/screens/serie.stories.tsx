import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import still from '../fixture-posters/tt9000101-backdrop.svg?url'
import face from '../fixture-posters/tt9000601.svg?url'
import { FilmScreen } from '../film-screen'
import { onScreen } from './screen.fixture'
import { SPLIT_COURS } from '../../../../packages/finder/story-parts'
import { withParts, withSimilar } from './similar.fixture'
import { ANIME_SHOW, playable, SHOW_PAGE } from './title-samples.fixture'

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

/** Bruno, past the first episode. */
const HALFWAY = {
  id: SHOW_PAGE.id,
  about: { imdbUrl: SHOW_PAGE.imdbUrl },
  viewerProgress: { watched: ['tt9000711'], next: 'T1E2' },
}

/** A series her Casa plays: the header's play action has the velvet. */
export const ComFonte: StoryObj<typeof FilmScreen> = {
  args: {
    page: playable(SHOW_PAGE),
    view: HALFWAY,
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

/** The page with what TMDB brings of a series (#3178): the wide image, and
 * a photo of the first of the cast. */
const WITH_ART = playable({
  ...SHOW_PAGE,
  details: {
    ...SHOW_PAGE.details,
    backdrop: still,
    cast: SHOW_PAGE.details.cast.map((member, at) => ({
      ...member,
      photo: at === 0 ? face : null,
    })),
  },
})

/** The Elenco under the wide image; who has no photo keeps the initials. */
export const Elenco: StoryObj<typeof FilmScreen> = {
  args: { page: WITH_ART },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByTestId('film-backdrop')).toBeVisible()
    await userEvent.click(canvas.getByRole('tab', { name: 'Elenco' }))
    const [marta, caio] = canvas
      .getAllByRole('listitem')
      .filter((item) => /Marta Lume|Caio Pena/.test(item.textContent))
    await expect(marta!.querySelector('img')).toHaveAttribute('src', face)
    await expect(caio!.querySelector('img')).toBeNull()
    await expect(caio).toHaveTextContent('CP')
  },
}

/** An episode while its source starts: the series' wide image behind. */
export const Carregando: StoryObj<typeof FilmScreen> = {
  args: { page: WITH_ART, view: HALFWAY },
  beforeEach: () => {
    const { fetch } = globalThis
    globalThis.fetch = () => new Promise<Response>(() => undefined)
    return () => {
      globalThis.fetch = fetch
    }
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Assistir T1E2' }))
    // The player's piece loads with the first play.
    await waitFor(
      () =>
        expect(
          canvasElement.querySelector('[data-cut-area] img'),
        ).toHaveAttribute('src', still),
      { timeout: 10_000 },
    )
  },
}

/** The IMDb lists the series twice (#3377): Sobre links to its other release. */
export const OutroLancamento: StoryObj<typeof FilmScreen> = {
  args: {
    page: playable({
      ...SHOW_PAGE,
      otherRelease: {
        id: 'tt9000791',
        title: SHOW_PAGE.title,
        year: 2024,
        shown: false,
      },
    }),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Sobre' }))
    await expect(
      canvas.getByRole('link', {
        name: `Outro lançamento: ${SHOW_PAGE.title} (2024)`,
      }),
    ).toHaveAttribute('href', '/serie/tt9000791')
  },
}

/** The parts of an anime (#4189), under a button beside its Temporadas. */
export const Partes: StoryObj<typeof FilmScreen> = {
  args: { page: ANIME_SHOW },
  decorators: [withParts(ANIME_SHOW, SPLIT_COURS)],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Partes' }))
    await userEvent.click(await canvas.findByText('Temporada 2, parte 1'))
    await expect(
      canvas.getByRole('button', {
        name: 'Vi esta parte, Temporada 2, parte 1',
      }),
    ).toBeVisible()
  },
}

/** A series' Parecidos, beside its Episódios. */
export const Parecidos: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar(SHOW_PAGE)],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Parecidos' }))
    await expect(
      canvas.getByRole('link', { name: 'O que assistir parecido com esta?' }),
    ).toHaveAttribute('href', '/sessoes/nova?parecido=tt9000701&tipo=serie')
  },
}

/** "Por tema" (#3842): a row per theme, whose name opens Explorar. */
export const ParecidosPorTema: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar(SHOW_PAGE)],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Parecidos' }))
    await userEvent.click(
      await canvas.findByRole('radio', { name: 'Por tema' }),
    )
    const row = canvas.getByRole('region', { name: 'Cidade pequena' })
    await expect(
      within(row).getByRole('link', { name: 'Cidade pequena' }),
    ).toHaveAttribute('href', '/explorar?tag=small+town')
    await expect(
      within(row).getByRole('link', { name: /^Central do Brasil/ }),
    ).toBeVisible()
    await expect(canvas.getByRole('region', { name: 'Família' })).toBeVisible()
  },
}
