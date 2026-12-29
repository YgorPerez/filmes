import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import type {
  ToWatchCard,
  ToWatchFields,
  ToWatchView,
} from '@filmes/finder/to-watch'
import { TO_WATCH } from '@filmes/finder/to-watch-words'
import { REMOVE_CONTINUE } from '@filmes/finder/remove-continue'
import { PageSkeleton } from '../page-skeleton'
import type { CardSends } from '../card-marks'
import { ToWatchScreen } from '../to-watch'
import { onScreen } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// `/para-ver` (#3683): what Bruno still has to watch. A film he stopped and a
// série he follows, then his Minha lista, one title of it from Letterboxd.

const [farol, milagres, cidade, central, ainda] = SAMPLE_CARDS as [
  ToWatchCard,
  ToWatchCard,
  ToWatchCard,
  ToWatchCard,
  ToWatchCard,
]
const FILMS: ToWatchCard[] = [
  {
    ...milagres,
    started: true,
    household: 'casa',
    position: 38 * 60_000,
    lengthMs: 96 * 60_000,
  },
  {
    id: 'tt9050701',
    kind: 'show',
    title: 'Vila Serena',
    year: 2019,
    seasonCount: 2,
    watchlist: 'filmes',
    started: true,
    household: 'casa',
    position: 0,
    episode: {
      episode: 'tt9050725',
      code: 'T2E5',
      season: 2,
      number: 5,
      title: 'A volta',
    },
  },
  { ...farol, watchlist: 'filmes' },
  { ...central, watchlist: 'letterboxd' },
  { ...ainda, watchlist: 'filmes' },
]

/** The posts of the sheet, answered as the server does. */
const sends: CardSends = {
  seen: async (_, said) => ({
    mark: typeof said === 'number' ? said : 'seen',
    undo: ['ja_vistos:1' as never],
  }),
  undo: async () => ({ mark: null, undo: [] }),
  unsee: async () => ({ due: Date.now() + 10_000 }),
  restore: async () => ({}),
  list: async (_, on) => ({ watchlist: on ? 'filmes' : null }),
}

type Args = {
  page: ToWatchView
  start?: ToWatchFields
  pending?: boolean
  onRemove: (film: ToWatchCard) => Promise<boolean>
  onReadAgain: () => void
}

/** The page over a list that loses what leaves it. */
function Page({ page, start = {}, ...props }: Args) {
  const [films, setFilms] = useState(page.films)
  const [fields, setFields] = useState(start)
  return (
    <ToWatchScreen
      {...props}
      page={{
        ...page,
        films,
        total: page.total - page.films.length + films.length,
      }}
      fields={fields}
      onFields={setFields}
      sends={sends}
      onLeave={(gone) =>
        setFilms((now) => now.filter((film) => film.id !== gone.id))
      }
    />
  )
}

export default {
  title: 'Screens/Para ver',
  component: Page,
  ...onScreen('/para-ver'),
  args: {
    page: { films: FILMS, total: FILMS.length, next: null },
    onRemove: fn(async () => true),
    onReadAgain: fn(),
  },
} satisfies Meta<typeof Page>

type Story = StoryObj<typeof Page>

/** The links of the cards alone: a sheet is drawn inside its card, and its own
 * links are there until it has wholly closed. */
const cards = (canvas: HTMLElement) =>
  within(within(canvas).getByRole('list', { name: 'Para ver' }))
    .getAllByRole('link')
    .filter((link) => link.dataset.cardTitle !== undefined)
const titles = (canvas: HTMLElement) =>
  cards(canvas).map((card) => card.dataset.cardTitle)

/** The sheet with what it holds, which loads apart from it the first time. */
async function openSheet(canvas: HTMLElement, title: string) {
  await userEvent.click(within(canvas).getByLabelText('Opções: ' + title))
  const sheet = within(await within(document.body).findByRole('dialog'))
  await sheet.findAllByRole('link')
  return sheet
}
type Sheet = Awaited<ReturnType<typeof openSheet>>
const closeSheet = (sheet: Sheet) =>
  userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))

/** A started title resumes and says where it stopped; another opens its page. */
export const Web: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('5 títulos')).toBeVisible()
    const [film, show, listed] = cards(canvasElement)
    await expect(film).toHaveAttribute('href', '/filme/tt9000601#continuar')
    await expect(film).toHaveAccessibleName(/visto 40%, continuar assistindo$/)
    await expect(show).toHaveAttribute('href', '/serie/tt9050701#tt9050725')
    await expect(show).toHaveAccessibleName(/T2E5, continuar assistindo$/)
    await expect(listed).toHaveAttribute('href', '/filme/tt9000101')
    // The way back has the same name.
    const tabs = within(canvas.getByRole('navigation', { name: 'Principal' }))
    await expect(tabs.getByRole('link', { name: 'Você' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(
      within(canvas.getByRole('main')).getByRole('link', { name: 'Você' }),
    ).toHaveAttribute('href', '/voce')
  },
}

/** The situation is one of five, the kinds and the order combine with it,
 * and each choice is an address. */
export const Filters: Story = {
  args: { start: { situacao: 'comecados', tipo: 'serie', ordem: 'curtos' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const situations = within(
      canvas.getByRole('navigation', { name: 'O que mostrar' }),
    )
    await expect(
      situations.getByRole('link', { name: 'Começados' }),
    ).toHaveAttribute('aria-current', 'page')
    const list = situations.getByRole('link', { name: 'Minha lista' })
    await expect(list).toHaveAttribute(
      'href',
      '/para-ver?tipo=serie&ordem=curtos&situacao=minha-lista',
    )
    await userEvent.click(list)
    await expect(list).toHaveAttribute('aria-current', 'page')
    await expect(
      canvas.getByRole('button', { name: 'Ordenar e exibir: Mais curtos' }),
    ).toBeVisible()
  },
}

/** A Já vi takes the card away once the sheet closes; the focus goes to the
 * card that took its place. */
export const Leaves: Story = {
  play: async ({ canvasElement }) => {
    const sheet = await openSheet(canvasElement, 'O Farol de Areia')
    await userEvent.click(sheet.getByRole('button', { name: 'Já vi' }))
    await sheet.findByRole('button', { name: 'Desfazer' })
    await expect(titles(canvasElement)).toContain('O Farol de Areia')
    await closeSheet(sheet)
    await waitFor(() =>
      expect(titles(canvasElement)).toEqual([
        'Milagres de Domingo',
        'Vila Serena',
        'Central do Brasil',
        'Ainda Estou Aqui',
      ]),
    )
    await expect(within(canvasElement).getByText('4 títulos')).toBeVisible()
    await waitFor(() => expect(cards(canvasElement)[2]).toHaveFocus())
  },
}

/** Pressed twice in the open sheet, Minha lista changes nothing. */
export const TakenBack: Story = {
  play: async ({ canvasElement }) => {
    const sheet = await openSheet(canvasElement, 'O Farol de Areia')
    const list = sheet.getByRole('button', { name: 'Minha lista' })
    await userEvent.click(list)
    await waitFor(() => expect(list).toHaveAttribute('aria-pressed', 'false'))
    await userEvent.click(list)
    await waitFor(() => expect(list).toHaveAttribute('aria-pressed', 'true'))
    await closeSheet(sheet)
    await waitFor(() =>
      expect(within(document.body).queryByRole('dialog')).toBeNull(),
    )
    await expect(titles(canvasElement)).toHaveLength(5)
  },
}

/** Remover de Continuar assistindo is sent as the sheet closes, and a second
 * press takes it back. */
export const Removed: Story = {
  play: async ({ args, canvasElement }) => {
    const sheet = await openSheet(canvasElement, 'Milagres de Domingo')
    const remove = sheet.getByRole('button', { name: REMOVE_CONTINUE.remove })
    await userEvent.click(remove)
    await userEvent.click(remove)
    await expect(remove).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(remove)
    await expect(args.onRemove).not.toHaveBeenCalled()
    await closeSheet(sheet)
    await waitFor(() =>
      expect(titles(canvasElement)).not.toContain('Milagres de Domingo'),
    )
    await expect(args.onRemove).toHaveBeenCalledTimes(1)
  },
}

/** Leaving the page with the sheet open sends it too. */
export const RemovedOnTheWayOut: Story = {
  play: async ({ args, canvasElement }) => {
    const sheet = await openSheet(canvasElement, 'Milagres de Domingo')
    await userEvent.click(
      sheet.getByRole('button', { name: REMOVE_CONTINUE.remove }),
    )
    dispatchEvent(new Event('pagehide'))
    await expect(args.onRemove).toHaveBeenCalledTimes(1)
  },
}

/** On her list too, it stays, and the page is read again. */
export const RemovedFromStarted: Story = {
  play: async ({ args, canvasElement }) => {
    const sheet = await openSheet(canvasElement, 'Vila Serena')
    await userEvent.click(
      sheet.getByRole('button', { name: REMOVE_CONTINUE.remove }),
    )
    await closeSheet(sheet)
    await waitFor(() => expect(args.onReadAgain).toHaveBeenCalledTimes(1))
    await expect(titles(canvasElement)).toContain('Vila Serena')
  },
}

export const RemoveFails: Story = {
  args: { onRemove: fn(async () => false) },
  play: async ({ canvasElement }) => {
    const sheet = await openSheet(canvasElement, 'Milagres de Domingo')
    await userEvent.click(
      sheet.getByRole('button', { name: REMOVE_CONTINUE.remove }),
    )
    await closeSheet(sheet)
    await expect(
      await within(canvasElement).findByRole('alert'),
    ).toHaveTextContent(REMOVE_CONTINUE.failed)
    await expect(titles(canvasElement)).toHaveLength(5)
  },
}

/** Nothing saved nor started: how a title gets there, and no filters. */
export const Empty: Story = {
  args: { page: { films: [], total: 0, next: null } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: TO_WATCH.empty.explore }),
    ).toHaveAttribute('href', '/explorar')
    await expect(
      canvas.queryByRole('navigation', { name: TO_WATCH.situation }),
    ).toBeNull()
  },
}

/** Only séries she put aside: the filters are there, as the way to them (#4190). */
export const OnlyAside: Story = {
  args: { page: { films: [], total: 0, next: null, aside: 1 } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Pausadas' }),
    ).toHaveAttribute('href', '/para-ver?situacao=pausadas')
  },
}

/** The filters leave nothing, and go there. */
export const NoneUnderFilters: Story = {
  args: {
    page: { films: [], total: 0, next: null },
    start: { situacao: 'comecados', tipo: 'anime' },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: TO_WATCH.filtered.clear,
      }),
    ).toHaveAttribute('href', '/para-ver')
  },
}

/** Another filter's titles are on their way. */
export const Pending: Story = {
  args: { pending: true, start: { situacao: 'minha-lista' } },
}

/** The page's own skeleton. */
export const Opening: Story = {
  render: () => <PageSkeleton shape="grid" />,
}

/** Already seen before he started it again: the mark it came with takes
 * nothing away. */
export const SeenBefore: Story = {
  args: {
    page: {
      films: [{ ...cidade, started: true, household: 'casa', progress: 0.3 }],
      total: 1,
      next: null,
    },
  },
  play: async ({ canvasElement }) => {
    await expect(titles(canvasElement)).toEqual(['Cidade de Deus'])
  },
}
