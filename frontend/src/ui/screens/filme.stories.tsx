import { OTHER_TITLES } from '@filmes/finder/other-titles'
import { PREVIEW } from '@filmes/finder/preview-words'
import { brazilLine, RELEASES } from '@filmes/finder/release-dates'
import type { TitlePage } from '@filmes/finder/title-page'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, screen, within } from 'storybook/test'
import { FilmScreen } from '../film-screen'
import { ALL } from '../title-writeups.fixture'
import { onScreen } from './screen.fixture'
import {
  withOtherTitles,
  withOutsideReviews,
  withReleases,
  withSimilar,
  withVideos,
} from './similar.fixture'
import { FILM_PAGE, playable } from './title-samples.fixture'

// `/filme/$id`, a film's page (#472) as a Dono reads it in the app shell:
// the Catálogo's part, her Nota prevista and why, and her actions.

export default {
  title: 'Screens/Filme',
  component: FilmScreen,
  ...onScreen('/filme/tt9000101'),
  args: {
    page: FILM_PAGE,
    view: null,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
  },
} satisfies Meta<typeof FilmScreen>

export const Web: StoryObj<typeof FilmScreen> = {
  play: async ({ canvas }) => {
    // Nobody wrote of it here (#3832).
    await expect(
      canvas.queryByRole('region', { name: 'Resenhas do Finder' }),
    ).toBeNull()
    // Nor has the Guardian (#3850).
    await expect(canvas.queryByText('Notícias')).toBeNull()
    // The still runs from edge to edge, at every width.
    const still = canvas.getByTestId('film-backdrop')
    await expect(still.offsetWidth).toBe(still.parentElement!.offsetWidth)
  },
}

/** A film her Casa plays, already on her list and stopped halfway. */
export const ComFonte: StoryObj<typeof FilmScreen> = {
  args: { page: playable(FILM_PAGE) },
  play: async ({ canvas, userEvent }) => {
    const own = () => canvas.getByText('Usar arquivo ou link próprio')
    await expect(own()).not.toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Mais opções' }))
    await expect(own()).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Baixar no celular' }),
    ).toBeVisible()
  },
}

/** Sobre is open first, in this order, and Elenco one tap or arrow away. */
export const Abas: StoryObj<typeof FilmScreen> = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const tab = (name: string) => canvas.getByRole('tab', { name })
    await expect(
      canvas.getAllByRole('tab').map((item) => item.textContent),
    ).toEqual(['Sobre', 'Elenco'])
    await expect(tab('Sobre')).toHaveAttribute('aria-selected', 'true')
    const order = ['sinopse', 'por-que', 'onde-assistir', 'ficha'].map((id) =>
      canvasElement.querySelector('#' + id)!,
    )
    for (const [n, section] of order.slice(1).entries())
      await expect(
        order[n]!.compareDocumentPosition(section) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    await userEvent.click(tab('Elenco'))
    await expect(canvas.getByText('Marta Lume')).toBeVisible()
    await expect(order[0]).not.toBeVisible()
    await expect(window.location.hash).toBe('#elenco')
    await userEvent.keyboard('{ArrowRight}')
    await expect(tab('Sobre')).toHaveFocus()
    await expect(order[0]).toBeVisible()
    await expect(window.location.hash).toBe('')
  },
}

const ABOUT: TitlePage['about'] = { imdbUrl: FILM_PAGE.imdbUrl }

/** When it opens (#3812): Brazil's dates in the header, the first ones of
 * the other countries in a rail, and all of them in the sheet, by type and
 * date or by country. */
export const Estreias: StoryObj<typeof FilmScreen> = {
  args: {
    view: {
      id: FILM_PAGE.id,
      about: {
        ...ABOUT,
        brazil: brazilLine({ cinema: '2012-06-14', digital: '2012-09-20' })!,
        foreignReleases: true,
      },
    },
  },
  decorators: [withReleases(FILM_PAGE.id)],
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText(/^No Brasil: 14 jun 2012/)).toBeVisible()
    const section = canvas.getByRole('region', { name: RELEASES.title })
    section.scrollIntoView()
    await within(section).findByText('Pré-estreia: 20 abr 2012 · TP')
    await expect(within(section).queryByText('Brasil')).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: PREVIEW.allOf(RELEASES.title) }),
    )
    const sheet = within(
      await screen.findByRole('dialog', { name: RELEASES.title }),
    )
    await expect(await sheet.findByText('Pré-estreia')).toBeVisible()
    const byDate = await sheet.findByRole('radio', { name: 'Por data' })
    await expect(byDate).toBeChecked()
    // The arrows move between the two, as a screen reader says.
    byDate.focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect(sheet.getByRole('radio', { name: 'Por país' })).toBeChecked()
    await expect(sheet.queryByText('Pré-estreia')).toBeNull()
    await expect(sheet.getByText('Limitada: 1 jun 2012 · PG-13')).toBeVisible()
    const first = sheet.getByText('África do Sul')
    await expect(
      first.compareDocumentPosition(sheet.getByText('Alemanha')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    await userEvent.click(byDate)
    await expect(sheet.getByText('Pré-estreia')).toBeVisible()
  },
}

/** Its names in other countries (#3815): a rail, and one row a title in the
 * sheet; one in another script reads in its own direction. */
export const OutrosTitulos: StoryObj<typeof FilmScreen> = {
  args: {
    view: { id: FILM_PAGE.id, about: { ...ABOUT, otherTitles: true } },
  },
  decorators: [withOtherTitles(FILM_PAGE.id)],
  play: async ({ canvas, userEvent }) => {
    const section = canvas.getByRole('region', { name: OTHER_TITLES.title })
    section.scrollIntoView()
    const card = await within(section).findByText('منارة الرمال (الجزء 1)')
    await expect(card).toHaveAttribute('lang', 'ar')
    await expect(getComputedStyle(card).direction).toBe('rtl')
    await userEvent.click(
      canvas.getByRole('button', { name: PREVIEW.allOf(OTHER_TITLES.title) }),
    )
    const sheet = within(
      await screen.findByRole('dialog', { name: OTHER_TITLES.title }),
    )
    const german = await sheet.findByText('Der Sandleuchtturm')
    await expect(german).toBeVisible()
    await expect(sheet.getByText('Alemanha, Áustria, Suíça')).toBeVisible()
    const arabic = sheet.getByText('منارة الرمال (الجزء 1)')
    await expect(getComputedStyle(arabic).direction).toBe('rtl')
    // It starts at the row's left, where the others do.
    await expect(arabic.getBoundingClientRect().left).toBe(
      german.getBoundingClientRect().left,
    )
    await expect(sheet.getByText('Zandvuurtoren')).not.toHaveAttribute('lang')
    await expect(sheet.getByText('País não informado')).toBeVisible()
  },
}

/** Its other videos (#3838): nothing of YouTube is asked for until she taps
 * one, which a story never does. */
export const Videos: StoryObj<typeof FilmScreen> = {
  args: { page: { ...FILM_PAGE, otherVideos: true } },
  decorators: [withVideos(FILM_PAGE.id)],
  play: async ({ canvas, canvasElement }) => {
    canvas.getByRole('region', { name: 'Vídeos' }).scrollIntoView()
    await expect(
      await canvas.findByRole('button', { name: /O Farol de Areia \| Teaser/ }),
    ).toBeVisible()
    await expect(canvas.getByText('Bastidores')).toBeInTheDocument()
    await expect(canvas.getByText(/The storm arrives/)).toHaveAttribute(
      'lang',
      'en',
    )
    await expect(canvasElement.querySelector('iframe')).toBeNull()
  },
}

/** Everything Sobre has, in the order of the spec #4515. On a wide page the
 * same order fills the left column and then the right. */
const EVERYTHING = {
  page: { ...FILM_PAGE, otherVideos: true as const },
  view: {
    id: FILM_PAGE.id,
    about: {
      ...ABOUT,
      foreignReleases: true as const,
      otherTitles: true as const,
    },
    writeups: { total: 6, canReact: true, items: ALL.slice(0, 3) },
    outside: true,
  },
}
const everythingRead = [
  withOutsideReviews(FILM_PAGE.id),
  withVideos(FILM_PAGE.id),
  withReleases(FILM_PAGE.id),
  withOtherTitles(FILM_PAGE.id),
]

async function inOrder(canvasElement: HTMLElement, ids: readonly string[]) {
  const found = [...canvasElement.querySelectorAll('#sobre [id]')]
    .map(({ id }) => id)
    .filter((id) => ids.includes(id))
  await expect(found).toEqual(ids)
}

/** What starts at the page's left, on a page of two columns. */
const atLeft = (canvasElement: HTMLElement, id: string) => {
  const { left } = canvasElement
    .querySelector(`#${id}`)!
    .getBoundingClientRect()
  return left < window.innerWidth / 2
}

export const Ordem: StoryObj<typeof FilmScreen> = {
  args: EVERYTHING,
  decorators: everythingRead,
  play: async ({ canvasElement }) => {
    await inOrder(canvasElement, [
      'sinopse',
      'por-que',
      'onde-assistir',
      'videos',
      'resenhas',
      'resenhas-trakt',
      'ficha',
      'estreias',
      'outros-titulos',
    ])
    await expect(atLeft(canvasElement, 'videos')).toBe(true)
    if (window.innerWidth < 900) return
    await expect(atLeft(canvasElement, 'resenhas')).toBe(false)
    await expect(atLeft(canvasElement, 'ficha')).toBe(false)
  },
}

/** A visitor has no reasons: the left column goes on until the Ficha. */
export const OrdemVisitante: StoryObj<typeof FilmScreen> = {
  args: {
    ...EVERYTHING,
    page: { ...EVERYTHING.page, viewer: null },
    visitor: true,
  },
  decorators: everythingRead,
  play: async ({ canvasElement }) => {
    await inOrder(canvasElement, [
      'sinopse',
      'onde-assistir',
      'videos',
      'resenhas',
      'resenhas-trakt',
      'ficha',
      'estreias',
      'outros-titulos',
    ])
    await expect(atLeft(canvasElement, 'resenhas')).toBe(true)
    if (window.innerWidth < 900) return
    await expect(atLeft(canvasElement, 'ficha')).toBe(false)
  },
}

/** TMDB has no date of it: the page says nothing of releases, and
 * nothing of other names (#3815) where IMDb has none. */
export const SemEstreiasNemTitulos: StoryObj<typeof FilmScreen> = {
  args: { view: { id: FILM_PAGE.id, about: ABOUT } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(/No Brasil/)).toBeNull()
    await expect(canvas.queryByText('Estreias em outros países')).toBeNull()
    await expect(canvas.queryByText('Outros títulos')).toBeNull()
    await expect(canvas.queryByText('Vídeos')).toBeNull()
  },
}

/** Resenhas (#3832), after Onde assistir. */
export const Resenhas: StoryObj<typeof FilmScreen> = {
  decorators: [withOutsideReviews(FILM_PAGE.id)],
  args: {
    view: {
      id: FILM_PAGE.id,
      about: { imdbUrl: `https://www.imdb.com/title/${FILM_PAGE.id}/` },
      writeups: { total: 6, canReact: true, items: ALL.slice(0, 3) },
      outside: true,
    },
  },
  play: async ({ canvas, canvasElement }) => {
    const section = canvas.getByRole('region', { name: 'Resenhas do Finder' })
    await expect(
      canvasElement
        .querySelector('#onde-assistir')!
        .compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  },
}

/** Notícias (#3850), closed, after the Resenhas and the ones from Trakt
 * (#3833). */
export const Noticias: StoryObj<typeof FilmScreen> = {
  decorators: [withOutsideReviews(FILM_PAGE.id)],
  args: {
    view: {
      id: FILM_PAGE.id,
      about: { imdbUrl: `https://www.imdb.com/title/${FILM_PAGE.id}/` },
      writeups: { total: 3, canReact: true, items: ALL.slice(0, 3) },
      outside: true,
      news: true,
    },
  },
  play: async ({ canvas }) => {
    const fold = canvas.getByText('Notícias')
    await expect(fold.closest('details')).not.toHaveAttribute('open')
    const order = [
      canvas.getByRole('region', { name: 'Resenhas do Finder' }),
      canvas.getByText('Resenhas do Trakt'),
      fold,
    ]
    for (const [i, section] of order.slice(1).entries())
      await expect(
        order[i]!.compareDocumentPosition(section) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
  },
}

/** Parecidos, once they are read: the Nova Sessão parecida over them, and
 * what she saw marked. */
export const Parecidos: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar(FILM_PAGE)],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Parecidos' }))
    await expect(window.location.hash).toBe('#parecidos')
    await expect(
      canvas.getByRole('link', { name: 'O que assistir parecido com este?' }),
    ).toHaveAttribute('href', '/sessoes/nova?parecido=tt9000101')
    await expect(
      canvas.getByRole('link', { name: /^Cidade de Deus/ }),
    ).toHaveAccessibleName(/Já vi/)
  },
}

/** Explorar's filters over them (#3841): in the address, and a list they leave
 * empty says so. */
export const ParecidosComFiltros: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar(FILM_PAGE)],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Parecidos' }))
    const panel = within(canvas.getByRole('tabpanel', { name: 'Parecidos' }))
    const seen = await panel.findByRole('link', { name: 'Já vi' })
    await expect(panel.queryByRole('link', { name: 'Séries' })).toBeNull()
    await userEvent.click(seen)
    await expect(window.location.search).toBe('?visto=sim')
    await expect(window.location.hash).toBe('#parecidos')
    await expect(panel.getByText('3 títulos')).toBeInTheDocument()
    await userEvent.click(panel.getByRole('link', { name: /^Já vi/ }))
    await expect(
      panel.getByText('Nenhum parecido com esses filtros'),
    ).toBeVisible()
    await userEvent.click(panel.getByRole('button', { name: 'Limpar filtros' }))
    await expect(window.location.search).toBe('')
    await expect(
      panel.getByRole('link', { name: /^Cidade de Deus/ }),
    ).toBeVisible()
  },
}

/** "Por tema" (#3842): a row per theme, whose name opens Explorar. */
export const ParecidosPorTema: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar(FILM_PAGE)],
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
    // Themes together (#3843) ask Explorar for all of their tags.
    await expect(
      canvas.getByRole('link', {
        name: 'Cidade pequena, família, aconchegante',
      }),
    ).toHaveAttribute(
      'href',
      '/explorar?tag=small+town%2Cfamily%2Cfeel-good&todas_tags=sim',
    )
  },
}

/** No theme has enough titles: the grid alone, with nothing to choose. */
export const ParecidosSemTema: StoryObj<typeof FilmScreen> = {
  decorators: [withSimilar(FILM_PAGE, [])],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Parecidos' }))
    await expect(
      canvas.getByRole('link', { name: /^Central do Brasil/ }),
    ).toBeVisible()
    await expect(canvas.queryByRole('radio')).toBeNull()
  },
}
