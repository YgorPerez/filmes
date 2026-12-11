// The film page (#472): a film the Dono never rated, with her Nota
// prevista; one she rated, with her Veto and Declarado; the 404; and the
// engine that failed. With the backdrop and without the critics (#570).
// With "Amigos que viram" (#600). A Série de TV's page with its seasons (#529).
// Redesigned for the phone (#990): dark by default, light too, Onde
// assistir, and the skeleton while it loads.
import type { FilmPage } from '@filmes/engine'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { FilmScreen, FilmScreenSkeleton, UnknownFilm } from './film-page'
import {
  FILM_PAGE_BACKDROP,
  FILM_PAGE_MANY_LINES,
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  SHOW_PAGE_FINISHED,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'
import { FILM_ACTIONS } from './film-actions.copy'
import { EMPTY_DETAILS } from './film-details.fixture'
import { FILM_PAGE } from './film-page.copy'
import { FILM_SOCIAL_SAMPLE } from './film-social.fixture'
import { FRIENDS_WATCHED } from './friends-watched.fixture'
import { WITH_LOGOS } from './watch-providers.fixture'

const meta = {
  component: FilmScreen,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  args: { page: FILM_PAGE_SAMPLE, providers: WITH_LOGOS },
  decorators: [dark],
} satisfies Meta<typeof FilmScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Shows the titles, the credits linked to their pages and the series. */
const titlesCreditsSeries = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', { level: 1, name: 'Cais 2' }),
  ).toBeTruthy()
  await expect(screen.getByText('Pier 2')).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: 'Helena Prado' }),
  ).toHaveProperty('href', expect.stringContaining('/nome/Q9000001'))
  await expect(screen.getByRole('link', { name: /Cais 3/ })).toHaveProperty(
    'href',
    expect.stringContaining('/filme/tt9016503'),
  )
  await expect(
    screen.getByText(/Cais 2/, { selector: '[aria-current]' }),
  ).toBeTruthy()
  await expect(screen.getByText('na Criterion Collection')).toBeTruthy()
  const why = screen.getByRole('list', { name: FILM_PAGE.why })
  await expect(within(why).getAllByRole('listitem')).toHaveLength(2)
}

/** Lists the viewer’s Nota, Vetos and Declarados. */
const herVetoAndDeclarado = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const you = screen.getByRole('region', { name: FILM_PAGE.you })
  await expect(within(you).getByText(/nunca vê terror/)).toBeTruthy()
  // Once on the page; the closed Editar's field holds it too.
  await expect(
    within(you).getByText(/odiei o final/, { ignore: 'textarea' }),
  ).toBeTruthy()
}

/** Says a Sessão’s Fonte by its day, without "repassado pelo Dono". */
const sessionFonte = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.getByText('Fonte: Sessão de 28 nov')).toBeTruthy()
  await expect(screen.queryByText(/repassad/)).toBeNull()
}

/** Says her Letterboxd tags as tags and her review as her text. */
const letterboxdTagsAndReview = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const you = within(screen.getByRole('region', { name: FILM_PAGE.you }))
  await expect(
    you.getByText('Você marcou com as tags cinema e chuva'),
  ).toBeTruthy()
  await expect(you.queryByText(/tag:/)).toBeNull()
  const review = within(you.getByRole('region', { name: FILM_PAGE.review }))
  await expect(
    review.getByText('Lindo, triste e lento. Vi duas vezes, "de novo".')
      .tagName,
  ).toBe('BLOCKQUOTE')
  await expect(you.queryByText(/“Lindo/)).toBeNull()
}

/** Shows the strongest 5 lines and folds the rest behind "Mais N motivos" (#1086). */
const strongestFive = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  // A line weighs against the film, so the list is "O que o filmes sabe"
  // (#1348), not "Por que pode ser para você".
  const shown = screen.getByRole('list', { name: FILM_PAGE.whyNeutral })
  await expect(within(shown).getAllByRole('listitem')).toHaveLength(5)
  const fold = canvasElement.querySelector('details')
  await expect(fold?.querySelector('summary')?.textContent).toContain(
    'Mais 4 motivos',
  )
  // Folded, never dropped.
  const folded = screen.getByRole('list', {
    name: 'Mais 4 motivos',
    hidden: true,
  })
  await expect(
    within(folded).getAllByRole('listitem', { hidden: true }),
  ).toHaveLength(4)
}

/** Has no fold with 5 lines or fewer. */
const noFold = async (canvasElement: HTMLElement) => {
  await expect(
    canvasElement.querySelector('details summary')?.textContent ?? '',
  ).not.toContain('motivo')
}

/** Marks a line against the film apart from one in favour (#1086). */
const lineAgainst = async (canvasElement: HTMLElement) => {
  const against = canvasElement.querySelector('li[data-against]')
  await expect(against?.textContent).toMatch(
    /^deu 5 de 10 a Tenet.*pesa contra/u,
  )
  await expect(canvasElement.querySelectorAll('li[data-against]')).toHaveLength(
    1,
  )
}

/** Puts her part right under the synopsis, in one column (#930). */
const herPartBeforeFicha = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const you = screen.getByRole('region', { name: FILM_PAGE.you })
  const details = screen.getByRole('heading', { name: 'Ficha técnica' })
  await expect(
    you.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
}

/** Says when the viewer only saw the film, with no lines. */
const seenWithoutLines = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.getByText(FILM_PAGE.withoutFact)).toBeTruthy()
  await expect(canvasElement.querySelector('p[lang="en"]')).toBeTruthy()
}

/** Leaves out every part the film lacks. */
const nothingTheFilmLacks = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.queryByRole('region', { name: FILM_PAGE.you })).toBeNull()
  await expect(screen.queryByText('Ficha técnica')).toBeNull()
  await expect(screen.queryByText(FILM_PAGE.distinctions)).toBeNull()
  await expect(screen.queryByText(FILM_PAGE.critics)).toBeNull()
  await expect(screen.queryByRole('img', { name: /Classificação/i })).toBeNull()
  await expect(screen.queryByTestId('film-backdrop')).toBeNull()
  await expect(screen.queryByText('Pier 2')).toBeNull()
}

/** Shows the Ficha técnica, the ClassInd badge and the critics. */
const fichaBadgeCritics = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', { name: 'Ficha técnica' }),
  ).toBeTruthy()
  await expect(screen.getByText('Duda Alves')).toBeTruthy()
  await expect(
    screen.getAllByRole('img', { name: 'Classificação indicativa: 14 anos' })
      .length,
  ).toBeGreaterThan(0)
  await expect(screen.getByText('93% no Rotten Tomatoes')).toBeTruthy()
  await expect(screen.queryByTestId('film-backdrop')).toBeNull()
}

/** Puts the backdrop behind the header. */
const backdropBehindHead = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const backdrop = screen.getByTestId('film-backdrop')
  await expect(backdrop.querySelector('img')?.getAttribute('src')).toBe(
    FILM_PAGE_BACKDROP.details.backdrop,
  )
  const header = backdrop.closest('header')!
  await expect(
    within(header).getByRole('heading', { level: 1, name: 'Cais 2' }),
  ).toBeTruthy()
}

/** Puts her actions right under the head. */
const actionsUnderHead = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const actions = screen.getByRole('region', {
    name: 'O que fazer com este filme',
  })
  const why = screen.getByRole('list', { name: FILM_PAGE.why })
  await expect(
    actions.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  await expect(
    actions.compareDocumentPosition(screen.getByText(/^Dez anos depois/)) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
}

/** Has "Registrar no diário" for the film and the friends who watched it. */
const diaryAndFriends = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const you = screen.getByRole('region', { name: FILM_PAGE.you })
  await expect(
    within(you).getByRole('link', { name: FILM_ACTIONS.logDiary }),
  ).toHaveProperty(
    'href',
    expect.stringContaining(`/diario?filme=${FILM_PAGE_SAMPLE.id}`),
  )
  await expect(
    screen.getByRole('region', { name: 'Amigos que viram' }),
  ).toBeTruthy()
}

/** Draws a show: its year range, episode length and seasons (#529). */
const finishedShow = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', { level: 1, name: 'Estação Norte' }),
  ).toBeTruthy()
  await expect(
    screen.getByText(
      new RegExp(`^2015–2022 · ${FILM_PAGE.episodeLength('30min')}`),
    ),
  ).toBeTruthy()
  await expect(screen.getByRole('list', { name: 'Temporada 2' })).toBeTruthy()
  // Her progress says it; no "Você já viu" for a show.
  await expect(screen.queryByText(/^Você já viu/u)).toBeNull()
  await expect(
    screen.getByRole('region', { name: FILM_PAGE.youShow }),
  ).toBeTruthy()
}

/** Says the engine failed. */
const engineFailed = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.getByText(FILM_PAGE.unavailable)).toBeTruthy()
}

/** Says the Catálogo has no such film and links home. */
const unknownFilm = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', { level: 1, name: FILM_PAGE.unknown.title }),
  ).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: FILM_PAGE.unknown.home }),
  ).toHaveProperty('href', expect.stringMatching(/\/$/))
}

/** #930: a seen film's Evidência goes under the neutral title. */
const neutralTitle = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('list', { name: FILM_PAGE.whyNeutral }),
  ).toBeTruthy()
  await expect(screen.queryByText(FILM_PAGE.why)).toBeNull()
}

/** Onde assistir, when TMDB knows. */
const whereToWatch = async (canvasElement: HTMLElement) => {
  const watch = within(canvasElement).getByRole('region', {
    name: 'Onde assistir',
  })
  await expect(within(watch).getByText('Netflix')).toBeTruthy()
}

const noRegion = (name: string) => async (canvasElement: HTMLElement) => {
  await expect(within(canvasElement).queryByRole('region', { name })).toBeNull()
}
const noWhereToWatch = noRegion('Onde assistir')
const noFriends = noRegion('Amigos que viram')

const BARE: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  originalTitle: null,
  year: null,
  runtime: null,
  duration: null,
  genres: [],
  directors: [],
  writers: [],
  cast: [],
  series: [],
  awards: [],
  curatedLists: [],
  synopsis: null,
  trailer: null,
  details: EMPTY_DETAILS,
  critics: [],
  viewer: null,
}

const VIEWER = FILM_PAGE_SAMPLE.viewer!
const RATED_VIEWER = FILM_PAGE_RATED.viewer!

export const NotRated: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cais 2' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Helena Prado' }),
    ).toHaveAttribute('href', '/nome/Q9000001')
    await expect(page.getByText(/Nota prevista para você: 8,8/)).toBeVisible()
    await titlesCreditsSeries(canvasElement)
    await noFold(canvasElement)
    await herPartBeforeFicha(canvasElement)
    await fichaBadgeCritics(canvasElement)
    await actionsUnderHead(canvasElement)
    await whereToWatch(canvasElement)
    await noFriends(canvasElement)
  },
}

export const Rated: Story = {
  args: { page: FILM_PAGE_RATED },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    // #1087: once, over the scale; a Sessão's Fonte by its day.
    await expect(page.getAllByText(/Sua nota/)).toHaveLength(1)
    await expect(page.getByText(/Sua nota: 10 de 10/)).toBeVisible()
    await expect(page.getByText('Fonte: Sessão de 28 nov')).toBeVisible()
    await expect(page.getByText(/Seu Veto: “nunca vê terror”/)).toBeVisible()
    // #930: her Letterboxd tags as tags, the list under a neutral title.
    await expect(
      page.getByText('Você marcou com as tags cinema e chuva'),
    ).toBeVisible()
    await expect(
      page.getByRole('list', { name: 'O que o filmes sabe' }),
    ).toBeVisible()
    await herVetoAndDeclarado(canvasElement)
    await sessionFonte(canvasElement)
    await letterboxdTagsAndReview(canvasElement)
    await neutralTitle(canvasElement)
  },
}

export const NotRatedLight: Story = { decorators: [light] }

/** 9 lines (#1086): the strongest 5, and the rest behind "Mais 4
 * motivos", which opens. */
export const ManyLines: Story = {
  args: { page: FILM_PAGE_MANY_LINES },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const more = page.getByText('Mais 4 motivos')
    await expect(more).toBeVisible()
    await expect(page.queryByText(/produzido por Caio Reis/u)).not.toBeVisible()
    await userEvent.click(more)
    await expect(page.getByText(/produzido por Caio Reis/u)).toBeVisible()
    await strongestFive(canvasElement)
    await lineAgainst(canvasElement)
  },
}

export const WithBackdrop: Story = {
  args: { page: FILM_PAGE_BACKDROP, friends: FRIENDS_WATCHED },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cais 2' }),
    ).toBeVisible()
    await expect(page.getByText('93% no Rotten Tomatoes')).toBeVisible()
    await backdropBehindHead(canvasElement)
  },
}

export const WithoutCritics: Story = {
  args: { page: { ...FILM_PAGE_SAMPLE, critics: [] } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Ficha técnica' }),
    ).toBeVisible()
    await expect(page.queryByText('Crítica')).toBeNull()
  },
}

export const AfterAnAction: Story = {
  args: { page: FILM_PAGE_RATED, notice: 'nota' },
}

/** The Listas the film is in and whose Favoritos (#1174), under Amigos
 * que viram. */
export const WithListsAndFavorites: Story = {
  args: { friends: FRIENDS_WATCHED, social: FILM_SOCIAL_SAMPLE },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Em 7 Listas' }),
    ).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Nos Favoritos de' }),
    ).toBeVisible()
  },
}

export const WithFriends: Story = {
  args: { friends: FRIENDS_WATCHED },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: 'Registrar no diário' }),
    ).toHaveAttribute('href', '/diario?filme=tt9016502')
    await expect(page.getByText('Média dos amigos: 7,5 de 10')).toBeVisible()
    await diaryAndFriends(canvasElement)
  },
}

export const WithoutViewer: Story = {
  args: { page: { ...FILM_PAGE_SAMPLE, viewer: null } },
}

export const WithBackdropLight: Story = {
  args: { page: FILM_PAGE_BACKDROP },
  decorators: [light],
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await engineFailed(canvasElement)
  },
}

/** A film with nothing but its title: every part it lacks is left out. */
export const Bare: Story = {
  args: { page: BARE, providers: undefined },
  play: async ({ canvasElement }) => {
    await nothingTheFilmLacks(canvasElement)
  },
}

/** She only saw it: no line to show, and the synopsis in English. */
export const SeenWithoutLines: Story = {
  args: {
    page: {
      ...FILM_PAGE_RATED,
      synopsisLanguage: 'en',
      viewer: {
        ...RATED_VIEWER,
        rating: null,
        lines: [],
        vetoes: [],
        statements: [],
      },
    },
  },
  play: async ({ canvasElement }) => {
    await seenWithoutLines(canvasElement)
  },
}

/** #930: the top line weighs against, so the title is the neutral one. */
export const TopLineAgainst: Story = {
  args: {
    page: {
      ...FILM_PAGE_SAMPLE,
      viewer: {
        ...VIEWER,
        lines: [
          {
            strength: 'moderate',
            text: 'deu 3 de 10 a Cais (2010), da mesma série',
            source: 'Letterboxd do Bruno',
            against: true,
          },
        ],
      },
    },
  },
  play: async ({ canvasElement }) => {
    await neutralTitle(canvasElement)
  },
}

export const WithoutProviders: Story = {
  args: { providers: undefined },
  play: async ({ canvasElement }) => {
    await noWhereToWatch(canvasElement)
  },
}

/** The friends could not be read: the page goes without them. */
export const FriendsUnread: Story = {
  args: { friends: null },
  play: async ({ canvasElement }) => {
    await noFriends(canvasElement)
  },
}

/** A show that ended (#529): both years, the seasons, her progress. */
export const ShowFinished: Story = {
  args: { page: SHOW_PAGE_FINISHED },
  play: async ({ canvasElement }) => {
    await finishedShow(canvasElement)
  },
}

/** While the page loads (#990): its shape, no spinner. */
export const Loading: Story = {
  render: () => <FilmScreenSkeleton />,
}

export const Unknown: Story = {
  render: () => <UnknownFilm />,
  play: async ({ canvasElement }) => {
    await unknownFilm(canvasElement)
  },
}

/** A Série de TV (#529): the year range, the seasons and her progress. */
export const Show: Story = {
  args: { page: SHOW_PAGE_SAMPLE },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Estação Norte' }),
    ).toBeVisible()
    await expect(page.getByText(/^2015– ·/)).toBeVisible()
    await expect(page.getByText(/^A seguir: T2E1/u)).toBeVisible()
  },
}
