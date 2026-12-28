import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { expect, screen, waitFor, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { ShowSeasons } from './film-seasons'
import { SPLIT_COURS } from '../../../packages/finder/story-parts'
import { withParts } from './screens/similar.fixture'
import {
  ANIME_SHOW,
  LONG_SHOW,
  playable,
  SHOW_PAGE,
} from './screens/title-samples.fixture'
import { useShowControls } from './show-controls'
import type { FilmPage } from '@filmes/engine'

// The seasons of a Série de TV on its page (#2974): where she is, the season
// she reads and its episodes, each with what plays or marks it.

function Seasons({ page }: { page: FilmPage }) {
  const show = useShowControls([], () => undefined)
  return <ShowSeasons show={show} page={page} />
}

const meta = {
  title: 'Title page/Seasons',
  component: Seasons,
  decorators: [dark],
  args: { page: SHOW_PAGE },
} satisfies Meta<typeof Seasons>
export default meta
type Story = StoryObj<typeof meta>

function calendarPage(all: boolean): FilmPage {
  const page = playable(SHOW_PAGE)
  return {
    ...page,
    viewer: { ...page.viewer!, progress: null },
    seasons: [
      {
        number: 1,
        episodes: page.seasons[0]!.episodes.map((item) => ({
          ...item,
          directors: ['Ana'],
          imdbRating: 8.2,
          synopsis: 'Um encontro na vila muda os planos da família.',
          today: '2026-11-20',
          airDate: !all && item.number === 2 ? '2026-11-20' : '2026-11-21',
        })),
      },
    ],
  }
}

export const MixedCalendar: Story = { args: { page: calendarPage(false) } }
export const Upcoming: Story = { args: { page: calendarPage(true) } }

export const HalfWay: Story = {}

/** Her Casa plays every episode. */
export const Playable: Story = { args: { page: playable(SHOW_PAGE) } }

export const Visitor: Story = { args: { page: { ...SHOW_PAGE, viewer: null } } }

/** The Catálogo has no episode of it. */
export const WithoutEpisodes: Story = {
  args: { page: { ...SHOW_PAGE, seasons: [] } },
}

type Canvas = ReturnType<typeof within>

/** The Episódios drawn, by the list's name. */
const cardsOf = (canvas: Canvas, list: string) =>
  within(canvas.getByRole('list', { name: list })).getAllByRole('listitem')

/** What the browser does with a card off screen. */
const skipping = (card: Element | undefined) =>
  getComputedStyle(card!).contentVisibility

const FIRST = 'Temporada 1, episódios 1 a 100'
const MIDDLE = 'Temporada 1, episódios 101 a 200'
const LAST = 'Temporada 1, episódios 201 a 250'
const RANGES = /^Escolher faixa de episódios\./
const SEASONS = /^Escolher temporada\./

type Play = {
  canvas: Canvas
  userEvent: { click: (on: Element) => Promise<void> }
}

/** Opens a selector, a sheet on the phone and a menu on the desktop, and
 * chooses. */
async function choose({ canvas, userEvent }: Play, what: RegExp, name: string) {
  await userEvent.click(canvas.getByRole('button', { name: what }))
  // The menu is drawn in the page's body.
  await userEvent.click(await screen.findByRole('button', { name }))
}

/** Scrolls on until the last card drawn is of `code`. */
const scrollTo = (canvas: Canvas, code: string) =>
  waitFor(
    async () => {
      const last = canvas.getAllByRole('listitem').at(-1)!
      last.scrollIntoView()
      await expect(last).toHaveTextContent(code)
    },
    { timeout: 20_000 },
  )

/** A Temporada of 250 (#3474): a part of the range of her next Episódio, from
 * it on, and the selector that jumps to another, all by the keyboard. */
export const Ranges: Story = {
  args: { page: LONG_SHOW },
  play: async ({ canvas, userEvent }) => {
    const cards = cardsOf(canvas, MIDDLE)
    await expect(cards[0]).toHaveTextContent(/T1E150 · Maré 150.*A seguir/)
    await expect(cards.length).toBeLessThan(50)
    // The browser leaves out the ones off screen.
    await expect(skipping(cards.at(-1))).toBe('auto')

    const button = canvas.getByRole('button', { name: RANGES })
    await expect(button).toHaveAccessibleName(
      'Escolher faixa de episódios. Episódios 101 a 200',
    )
    button.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Episódios 101 a 200' }),
      ).toHaveFocus(),
    )
    await expect(
      screen.getByRole('button', { name: 'Episódios 101 a 200' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await userEvent.tab()
    await expect(
      screen.getByRole('button', { name: 'Episódios 201 a 250' }),
    ).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: RANGES })).toHaveFocus(),
    )
    await expect(
      canvas.getByRole('button', { name: RANGES }),
    ).toHaveTextContent('201–250')
    await expect(cardsOf(canvas, LAST)[0]).toHaveTextContent(
      'T1E201 · Maré 201',
    )
    await expect(canvas.queryByRole('list', { name: MIDDLE })).toBeNull()
  },
}

/** The ones before come a range at a time, and fold at once. */
export const Earlier: Story = {
  args: { page: LONG_SHOW },
  play: async ({ canvas, userEvent }) => {
    const press = (name: string) =>
      userEvent.click(canvas.getByRole('button', { name }))
    await press('Ver os 49 episódios anteriores')
    await expect(cardsOf(canvas, MIDDLE)[0]).toHaveTextContent('T1E101 ·')
    await press('Ver os 100 episódios anteriores')
    await expect(cardsOf(canvas, FIRST)[0]).toHaveTextContent('T1E1 ·')
    await press('Recolher os anteriores')
    await expect(canvas.queryByRole('list', { name: FIRST })).toBeNull()
    await expect(cardsOf(canvas, MIDDLE)[0]).toHaveTextContent('T1E150 ·')
  },
}

/** The list goes on from a range to the next as she scrolls, with the
 * selector saying the one before her, and from the last card to the next
 * Temporada. */
export const GoesOn: Story = {
  args: { page: { ...LONG_SHOW, viewer: null } },
  play: async ({ canvas, userEvent }) => {
    await expect(cardsOf(canvas, FIRST).length).toBeLessThan(50)
    const range = canvas.getByRole('button', { name: RANGES })
    await expect(range).toHaveTextContent('1–100')
    await scrollTo(canvas, 'T1E250')
    await expect(cardsOf(canvas, FIRST)).toHaveLength(100)
    await expect(cardsOf(canvas, MIDDLE)[0]).toHaveTextContent('T1E101 ·')
    await waitFor(() => expect(range).toHaveTextContent('201–250'))
    cardsOf(canvas, MIDDLE)[50]!.scrollIntoView()
    await waitFor(() => expect(range).toHaveTextContent('101–200'))

    await userEvent.click(
      canvas.getByRole('button', { name: 'Ir para a Temporada 2' }),
    )
    const next = cardsOf(canvas, 'Temporada 2')
    await expect(next[0]).toHaveFocus()
    await expect(next[0]).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^Ir para/ })).toBeNull()
  },
}

/** The most without ranges: every card is there, as ever. */
export const WithoutRanges: Story = {
  args: { page: { ...LONG_SHOW, seasons: LONG_SHOW.seasons.slice(1) } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button', { name: RANGES })).toBeNull()
    // One Temporada is no choice.
    await expect(canvas.queryByRole('button', { name: SEASONS })).toBeNull()
    const cards = cardsOf(canvas, 'Temporada 2')
    await expect(cards).toHaveLength(100)
    await expect(skipping(cards.at(-1))).toBe('visible')
  },
}

/** A long Temporada alone, as Dragon Ball Z's: only the ranges are chosen. */
export const OneLongSeason: Story = {
  args: { page: { ...LONG_SHOW, seasons: LONG_SHOW.seasons.slice(0, 1) } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button', { name: SEASONS })).toBeNull()
    await expect(
      canvas.getByRole('button', { name: RANGES }),
    ).toHaveTextContent('Episódios 101–200')
  },
}

/** What plays goes on while she looks at another range or Temporada, and its
 * card, whose player has menus over its edge, is never cut. */
export const PlayingWhileBrowsing: Story = {
  args: { page: playable(LONG_SHOW) },
  beforeEach: () => {
    const { fetch } = globalThis
    globalThis.fetch = () => new Promise<Response>(() => undefined)
    return () => {
      globalThis.fetch = fetch
    }
  },
  play: async (context) => {
    const { canvas, canvasElement, userEvent } = context
    const card = canvasElement.querySelector('#tt9100150')!
    await userEvent.click(
      canvas.getByRole('button', { name: /^Reproduzir T1E150/ }),
    )
    await expect(skipping(card)).toBe('visible')
    await choose(context, RANGES, 'Episódios 1 a 100')
    await expect(canvas.getByRole('list', { name: FIRST })).toBeVisible()
    await expect(card).toBeInTheDocument()
    await expect(card).not.toBeVisible()
    await choose(context, SEASONS, 'Temporada 2')
    await expect(canvas.queryByRole('button', { name: RANGES })).toBeNull()
    await expect(card).toBeInTheDocument()
    // Back at hers, it is the one that was playing.
    await choose(context, SEASONS, 'Temporada 1')
    await expect(card).toBeVisible()
    await expect(cardsOf(canvas, MIDDLE)[0]).toBe(card)
  },
}

/** The address of an Episódio far from hers opens on its range, at it. */
export const LinkedEpisode: Story = {
  args: { page: LONG_SHOW },
  beforeEach: () => {
    const { href } = window.location
    window.history.replaceState(null, '', '#tt9100240')
    return () => window.history.replaceState(null, '', href)
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('button', { name: RANGES }),
    ).toHaveTextContent('201–250')
    await expect(cardsOf(canvas, LAST)[0]).toHaveTextContent(
      'T1E240 · Maré 240',
    )
  },
}

const PARTS = { name: 'Partes' }

/** What the page read stays as the story gave it. */
function Reads(Story: () => ReactNode) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      }),
  )
  return (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  )
}

/** The parts of an anime with split cours (#4189): each says where it is and
 * how much of it she watched, and opens on what she does with it. */
export const Parts: Story = {
  args: { page: ANIME_SHOW },
  decorators: [withParts(ANIME_SHOW, SPLIT_COURS), Reads],
  play: async ({ canvas, userEvent }) => {
    await expect(
      canvas.getByText('Nº 15 na série · 2020 · 24min'),
    ).toBeVisible()
    await userEvent.click(canvas.getByRole('button', PARTS))
    const sheet = within(await screen.findByRole('dialog', PARTS))
    const rows = sheet.getAllByRole('listitem')
    await expect(rows).toHaveLength(5)
    await expect(rows[0]).toHaveTextContent(
      /Temporada 1.*T1E1 a T1E12 · nº 1 a 12 · 2019.*Vista.*4,5/,
    )
    await expect(rows[1]).toHaveTextContent('2 de 8 vistos')
    await userEvent.click(sheet.getByText('O Farol Apagado, parte 1'))
    const part = within(rows[3]!)
    await expect(
      part.getByRole('button', {
        name: 'Vi esta parte, O Farol Apagado, parte 1',
      }),
    ).toBeVisible()
    await expect(
      part.getByRole('group', { name: 'Sua nota da parte' }),
    ).toBeVisible()
  },
}

/** A part takes her to its first Episódio, in the middle of a Temporada. */
export const GoesToAPart: Story = {
  args: { page: ANIME_SHOW },
  decorators: [withParts(ANIME_SHOW, SPLIT_COURS), Reads],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', PARTS))
    const sheet = within(await screen.findByRole('dialog', PARTS))
    await userEvent.click(sheet.getByText('Temporada 2, parte 2'))
    await userEvent.click(
      sheet.getByRole('button', {
        name: 'Ver os episódios de Temporada 2, parte 2',
      }),
    )
    const [card] = cardsOf(canvas, 'Temporada 2')
    await expect(card).toHaveTextContent('T2E9 · Vigia 9')
    await expect(card).toHaveFocus()
    const { top } = card!.getBoundingClientRect()
    await expect(top).toBeGreaterThanOrEqual(0)
    await expect(top).toBeLessThan(window.innerHeight / 2)
  },
}

/** One long Temporada in two parts: the number of the Episódio is the absolute
 * one already, and a part opens on the range it starts in. */
const ONE_SEASON = {
  ...LONG_SHOW,
  anime: true,
  seasons: LONG_SHOW.seasons.slice(0, 1).map((season) => ({
    ...season,
    episodes: season.episodes.map((e, i) => ({ ...e, absolute: i + 1 })),
  })),
} as const satisfies FilmPage

export const PartsOfOneSeason: Story = {
  args: { page: ONE_SEASON },
  decorators: [
    withParts(ONE_SEASON, [
      { label: 'Parte 1', size: 220 },
      { label: 'Parte 2', size: 30 },
    ]),
    Reads,
  ],
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByText(/na série/)).toBeNull()
    await userEvent.click(canvas.getByRole('button', PARTS))
    const sheet = within(await screen.findByRole('dialog', PARTS))
    await expect(sheet.getAllByRole('listitem')[0]).toHaveTextContent(
      'T1E1 a T1E220 · 2001',
    )
    await userEvent.click(sheet.getByText('Parte 2'))
    await userEvent.click(
      sheet.getByRole('button', { name: 'Ver os episódios de Parte 2' }),
    )
    await expect(cardsOf(canvas, LAST)[0]).toHaveTextContent('T1E221 ·')
    await expect(
      canvas.getByRole('button', { name: RANGES }),
    ).toHaveTextContent('201–250')
  },
}

/** An anime with no parts reads as it did. */
export const WithoutParts: Story = {
  args: { page: ONE_SEASON },
  decorators: [withParts(ONE_SEASON, []), Reads],
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button', PARTS)).toBeNull()
  },
}

export const CaughtUp: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Você está em dia até T2E3.')).toBeVisible()
    await expect(canvas.queryByText(/Você terminou a série/)).toBeNull()
  },
  args: {
    page: {
      ...SHOW_PAGE,
      viewer: {
        ...SHOW_PAGE.viewer!,
        progress: {
          watched: SHOW_PAGE.seasons.flatMap((s) =>
            s.episodes.map((e) => e.episode),
          ),
          last: 'T2E3',
          next: null,
          caughtUp: true,
        },
      },
    },
  },
}
