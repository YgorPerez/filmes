import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { ShowSeasons } from './film-seasons'
import { LONG_SHOW, playable, SHOW_PAGE } from './screens/title-samples.fixture'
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

const MIDDLE = 'Temporada 1, episódios 101 a 200'
const RANGES = /^Escolher faixa de episódios\./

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
    await expect(
      canvas.getByRole('button', { name: 'Ver os 49 episódios anteriores' }),
    ).toBeVisible()

    const choose = canvas.getByRole('button', { name: RANGES })
    await expect(choose).toHaveAccessibleName(
      'Escolher faixa de episódios. Episódios 101 a 200',
    )
    choose.focus()
    await userEvent.keyboard('{Enter}')
    await expect(
      canvas.getByRole('button', { name: 'Episódios 101 a 200' }),
    ).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect(choose).toHaveFocus()
    await expect(choose).toHaveAttribute('aria-expanded', 'false')
    await userEvent.keyboard('{Enter}')
    await userEvent.tab()
    await expect(
      canvas.getByRole('button', { name: 'Episódios 201 a 250' }),
    ).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(choose).toHaveFocus()
    await expect(choose).toHaveTextContent('201–250')
    await expect(
      cardsOf(canvas, 'Temporada 1, episódios 201 a 250')[0],
    ).toHaveTextContent('T1E201 · Maré 201')
    await expect(canvas.queryByRole('list', { name: MIDDLE })).toBeNull()
  },
}

/** The rest of the range comes as she scrolls, and no more than it. */
export const Grows: Story = {
  args: { page: { ...LONG_SHOW, viewer: null } },
  play: async ({ canvas }) => {
    const first = 'Temporada 1, episódios 1 a 100'
    await expect(cardsOf(canvas, first).length).toBeLessThan(50)
    await waitFor(
      async () => {
        const cards = cardsOf(canvas, first)
        cards.at(-1)!.scrollIntoView()
        await expect(cards).toHaveLength(100)
      },
      { timeout: 10_000 },
    )
    await expect(cardsOf(canvas, first).at(-1)).toHaveTextContent('T1E100')
  },
}

/** The most without ranges: every card is there, as ever. */
export const WithoutRanges: Story = {
  args: { page: { ...LONG_SHOW, seasons: LONG_SHOW.seasons.slice(1) } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button', { name: RANGES })).toBeNull()
    const cards = cardsOf(canvas, 'Temporada 2')
    await expect(cards).toHaveLength(100)
    await expect(skipping(cards.at(-1))).toBe('visible')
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
  play: async ({ canvas, canvasElement, userEvent }) => {
    const card = canvasElement.querySelector('#tt9100150')!
    await userEvent.click(
      canvas.getByRole('button', { name: /^Reproduzir T1E150/ }),
    )
    await expect(skipping(card)).toBe('visible')
    await userEvent.click(canvas.getByRole('button', { name: RANGES }))
    await userEvent.click(
      canvas.getByRole('button', { name: 'Episódios 1 a 100' }),
    )
    await expect(
      canvas.getByRole('list', { name: 'Temporada 1, episódios 1 a 100' }),
    ).toBeVisible()
    await expect(card).toBeInTheDocument()
    await expect(card).not.toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: /^Escolher temporada\./ }),
    )
    await userEvent.click(canvas.getByRole('button', { name: 'Temporada 2' }))
    await expect(canvas.queryByRole('button', { name: RANGES })).toBeNull()
    await expect(card).toBeInTheDocument()
    // Back at hers, it is the one that was playing.
    await userEvent.click(
      canvas.getByRole('button', { name: /^Escolher temporada\./ }),
    )
    await userEvent.click(canvas.getByRole('button', { name: 'Temporada 1' }))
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
    await expect(
      cardsOf(canvas, 'Temporada 1, episódios 201 a 250')[0],
    ).toHaveTextContent('T1E240 · Maré 240')
  },
}
