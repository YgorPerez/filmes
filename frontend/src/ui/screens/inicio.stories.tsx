import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import farolBackdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import type { HomeSession, HomeSessions } from '@filmes/finder/home-sessions'
import { Home, type GuideSetup } from '../home'
import { STORY_SENDS } from '../card-marks.fixture'
import { shelfRowQuery } from '../shelf-row-query'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { FILM_PAGE, SAMPLE_CARDS } from './title-samples.fixture'
// `home.tsx` loads this piece on its own; here it comes with the story, so no
// check waits for a file.
import '../last-session'

// `/`, Início as a Dono reads it (#987): the recommendation, O que assistir?,
// her Prateleiras and what lives under Hoje. Bruno is past the guide and
// has no Sessão tonight.

/** Para você, whose first film brings the hero's synopsis and backdrop. */
const forYou = SAMPLE_CARDS.map((film, i) =>
  i === 0
    ? { ...film, synopsis: FILM_PAGE.synopsis!, backdrop: farolBackdrop }
    : film,
)

/** A film she stopped halfway. */
const HALF_SEEN = {
  ...SAMPLE_CARDS[3]!,
  position: 2_400_000,
  lengthMs: 6_000_000,
}

const rows = (from: number) => [
  ...SAMPLE_CARDS.slice(from),
  ...SAMPLE_CARDS.slice(0, from),
]

const NONE: HomeSessions = {
  today: '2026-11-20',
  tonight: null,
  last: null,
  waiting: 0,
}

/** Three days ago, waiting to be told. */
const TO_TELL: HomeSession = {
  id: '2026-11-17-iara',
  date: '2026-11-17',
  people: [
    { person: 'bruno', name: 'Você' },
    { person: 'iara', name: 'Iara' },
  ],
  film: {
    title: SAMPLE_CARDS[1]!.title,
    poster: SAMPLE_CARDS[1]!.poster ?? null,
  },
  state: 'to-tell',
}

const TOLD: HomeSession = {
  ...TO_TELL,
  id: '2026-11-14-iara',
  date: '2026-11-14',
  people: [
    { person: 'bruno', name: 'Você', rating: 6 },
    { person: 'iara', name: 'Iara', rating: 9 },
    { person: 'teo', name: 'Teo', level: 'liked' },
  ],
  state: 'told',
}

const TONIGHT: HomeSessions = {
  ...NONE,
  tonight: {
    id: '2026-11-20-iara',
    date: '2026-11-20',
    people: ['Você', 'Iara'],
    films: ['Cidade de Deus', 'Central do Brasil', 'Ainda Estou Aqui'],
  },
}

/** Her home with `sessions`, past the guide unless `setup` says so. */
const homeWith = (
  sessions: Partial<HomeSessions>,
  setup: GuideSetup | null = null,
) => ({
  person: STORY_OWNER.person,
  setup,
  mcpUrl: null,
  sessions: { ...NONE, ...sessions },
})

const meta = {
  title: 'Screens/Inicio',
  component: Home,
  ...onScreen('/'),
  args: {
    home: homeWith({}),
    shelves: {
      shelves: [
        {
          key: 'for_you',
          title: 'Para você',
          slug: 'para-voce',
          total: 24,
          films: forYou,
        },
        {
          key: 'mood',
          title: 'Leve',
          slug: 'leve',
          total: 12,
          films: rows(2),
        },
        {
          key: 'watchlist',
          title: 'Da sua lista',
          slug: 'da-sua-lista',
          total: 6,
          films: rows(4),
        },
      ],
    },
    sends: STORY_SENDS,
    shows: null,
    unfinished: [HALF_SEEN],
  },
} satisfies Meta<typeof Home>

export default meta

type Story = StoryObj<typeof Home>

/** The page's velvet buttons: one, whatever else is on it. */
const velvets = (canvas: HTMLElement) =>
  [...canvas.querySelectorAll('main :is(a, button)[class~="bg-brand"]')].map(
    (button) => button.textContent,
  )

/** The page's blocks in the column, by their title, in order. */
const blocks = (canvas: HTMLElement) =>
  [...canvas.querySelectorAll('main > div section')].map(
    (section) => section.querySelector('h1, h2')?.textContent,
  )

/** The gap between any two blocks is the section's: none is empty (#2938). */
async function sectionGaps(canvas: HTMLElement) {
  const boxes = [...canvas.querySelectorAll('main > div section')].map(
    (section) => section.getBoundingClientRect(),
  )
  await expect(
    boxes.slice(1).map((box, i) => Math.round(box.top - boxes[i]!.bottom)),
  ).toEqual(boxes.slice(1).map(() => 32))
}

/** The recommendation is large and plays; O que assistir? is an outline. */
export const Web: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('link', { name: 'Assistir' }),
    ).toHaveAttribute('href', '/filme/tt9000101#continuar')
    await expect(velvets(canvasElement)).toEqual(['Assistir'])
    await page.findByRole('heading', { name: 'Continuar assistindo' })
    await expect(blocks(canvasElement)).toEqual([
      'O que vai ser hoje?',
      'Continuar assistindo',
      'Para você',
      'Leve',
      'Da sua lista',
    ])
    await sectionGaps(canvasElement)
    // The question and its button on one line, on the phone too (#2944).
    const [question, ask] = [
      page.getByRole('heading', { name: 'O que vai ser hoje?' }),
      page.getByRole('link', { name: 'O que assistir?' }),
    ].map((part) => part.getBoundingClientRect())
    await expect(question!.right).toBeLessThanOrEqual(ask!.left)
  },
}

/** The shows that open (#4087): a season says which it is and opens the show
 * at it, and the row leads to the Lançamentos with Séries alone. */
export const ShowsThatOpen: Story = {
  args: {
    shelves: {
      shelves: [
        {
          key: 'releases',
          title: 'Lançamentos',
          slug: 'lancamentos',
          total: 6,
          films: rows(1),
        },
        {
          key: 'openings',
          title: 'Estreias de séries',
          slug: 'estreias',
          href: '/explorar?destaque=lancamentos&tipo=serie',
          total: 6,
          films: rows(3).map((film, i) => ({
            ...film,
            id: `tt940820${i}`,
            kind: 'show' as const,
            ...(i === 0 && { newSeason: 4 }),
          })),
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const row = within(
      await within(canvasElement).findByRole('region', {
        name: 'Estreias de séries',
      }),
    )
    const [season, premiere] = row.getAllByRole('link', {
      name: /^(?!Ver todos)/,
    })
    await expect(season).toHaveAccessibleName(/Temporada 4/)
    await expect(season).toHaveTextContent('Temporada 4')
    await expect(season).toHaveAttribute('href', '/serie/tt9408200?temporada=4')
    await expect(premiere).toHaveAttribute('href', '/serie/tt9408201')
    await expect(row.getByRole('link', { name: /^Ver todos/ })).toHaveAttribute(
      'href',
      '/explorar?destaque=lancamentos&tipo=serie',
    )
    await sectionGaps(canvasElement)
  },
}

const LONG_TITLE =
  'Aquele Querido Mês de Agosto em que Ninguém Voltou para a Casa do Farol'

/** A long title is cut at one line (#2940), also in a card off screen, so no shelf
 * grows with it: the gap between any two sections is the section's (#2938). */
export const LongTitle: Story = {
  args: {
    shelves: {
      shelves: [
        {
          key: 'releases',
          title: 'Lançamentos',
          slug: 'lancamentos',
          total: 12,
          films: rows(1).map((film, i) =>
            i === 5 ? { ...film, title: LONG_TITLE } : film,
          ),
        },
        {
          key: 'mood',
          title: 'Leve',
          slug: 'leve',
          total: 6,
          films: rows(2),
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const title = await page.findByRole('heading', { name: LONG_TITLE })
    await expect(title.clientHeight).toBeLessThanOrEqual(20)
    await expect(title.scrollWidth).toBeGreaterThan(title.clientWidth)
    await sectionGaps(canvasElement)
  },
}

/** With a Sessão tonight, its way back keeps the velvet (#1417). */
export const Tonight: Story = {
  args: {
    home: homeWith({ ...TONIGHT, last: TO_TELL }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await page.findByRole('heading', { name: 'Sessão de hoje' })
    await page.findByRole('heading', { name: 'Última Sessão' })
    await expect(velvets(canvasElement)).toEqual(['Voltar para a Sessão'])
    await expect(blocks(canvasElement)[0]).toBe('Sessão de hoje')
    await expect(blocks(canvasElement)[1]).toBe('O que vai ser hoje?')
    await sectionGaps(canvasElement)
  },
}

/** One card at the end: Ver, Refazer and Contar como foi. */
export const ToTell: Story = {
  args: { home: homeWith({ last: TO_TELL }) },
  play: async ({ canvasElement }) => {
    const card = within(
      await within(canvasElement).findByRole('region', {
        name: 'Última Sessão',
      }),
    )
    await expect(
      [...card.getAllByRole('link'), ...card.getAllByRole('button')].map(
        (action) => action.textContent,
      ),
    ).toEqual(['Ver', 'Contar como foi', 'Refazer'])
    await expect(blocks(canvasElement).at(-1)).toBe('Última Sessão')
    await sectionGaps(canvasElement)
  },
}

/** Others wait too: a line leads to them. */
export const SeveralToTell: Story = {
  args: { home: homeWith({ last: TO_TELL, waiting: 2 }) },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole('link', { name: 'Mais 2 Sessões para contar' }),
    ).toHaveAttribute('href', '/sessoes?filtro=para-contar')
  },
}

/** Nobody confirmed a film, so the card has no picture and asks. */
export const ToTellNoFilm: Story = {
  args: { home: homeWith({ last: { ...TO_TELL, film: undefined } }) },
}

/** The first visit: the guide, then the same order, and no Sessão. */
export const FirstVisit: Story = {
  args: {
    unfinished: [],
    home: homeWith(
      {},
      {
        steps: [
          { step: 'taste', done: false, skipped: false },
          { step: 'connector', done: false, skipped: false },
        ],
        ratings: 0,
        needed: 10,
        fewRatings: true,
      },
    ),
  },
  play: async ({ canvas }) => {
    await canvas.findByRole('heading', { name: 'Para começar' })
    await expect(
      canvas.queryByRole('heading', { name: 'Última Sessão' }),
    ).toBeNull()
  },
}

/** Where the hero's film has no picture, the Finder's F stands in it. */
export const NoPicture: Story = {
  args: {
    shelves: {
      shelves: [
        {
          key: 'for_you',
          title: 'Para você',
          slug: 'para-voce',
          total: 4,
          films: SAMPLE_CARDS.slice(2),
        },
      ],
    },
  },
}

/** No shelf came: with nothing to watch, O que assistir? takes the velvet. */
export const NoShelves: Story = {
  args: {
    unfinished: [],
    shelves: Promise.resolve({ failed: true, shelves: [] }),
  },
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(velvets(canvasElement)).toEqual(['O que assistir?']),
    )
  },
}

/** What the row brings next, once the server refused it. */
const nextPage = {
  films: SAMPLE_CARDS.map((film, i) => ({ ...film, id: `tt90990${10 + i}` })),
  next: null,
}
let refused = false

/** The titles that did not come (#3487): the row ends in a card that asks for them again. */
export const RowFailed: Story = {
  beforeEach: () => {
    refused = false
  },
  args: {
    unfinished: [],
    rowOf: (shelf) =>
      shelfRowQuery(STORY_OWNER.person, shelf, async () => {
        if (refused) return nextPage
        refused = true
        return null
      }),
    shelves: {
      shelves: [
        {
          key: 'mood',
          title: 'Leve',
          slug: 'leve',
          total: 2 * SAMPLE_CARDS.length,
          films: rows(2),
        },
      ],
    },
  },
  play: async ({ canvas }) => {
    const row = within(await canvas.findByRole('region', { name: 'Leve' }))
    const cards = () => row.getAllByRole('heading', { level: 3 })
    const [first] = cards()
    cards().at(-1)!.scrollIntoView({ block: 'center' })
    const again = await row.findByRole('button', { name: /Tentar novamente/ })
    again.scrollIntoView({ block: 'center' })
    // As wide as the cards beside it.
    const poster = first!.closest('li')!.getBoundingClientRect()
    await expect(again.getBoundingClientRect().width).toBe(poster.width)
    const before = cards().length
    await userEvent.click(again)
    await waitFor(() => expect(cards().length).toBeGreaterThan(before))
    await expect(
      row.queryByRole('button', { name: /Tentar novamente/ }),
    ).toBeNull()
  },
}

/** The last Sessão, counted: what each one gave, in stars (#2965). */
export const Told: Story = {
  args: { home: homeWith({ last: TOLD, waiting: 1 }) },
  play: async ({ canvas }) => {
    const [bruno, iara, teo] = within(
      await canvas.findByRole('list', { name: 'Quem estava' }),
    ).getAllByRole('listitem')
    await expect(bruno).toHaveTextContent('3 de 5 estrelas')
    await expect(iara).toHaveTextContent('4,5 de 5 estrelas')
    await expect(teo).toHaveTextContent('Teogostou')
    await expect(
      canvas.queryByRole('link', { name: 'Contar como foi' }),
    ).toBeNull()
    await expect(
      canvas.getByRole('link', { name: '1 Sessão para contar' }),
    ).toBeVisible()
  },
}

export const Upcoming: Story = {
  args: {
    shelves: {
      shelves: [
        ...meta.args.shelves.shelves,
        {
          key: 'episodes',
          title: 'Próximos episódios',
          slug: 'proximos-episodios',
          total: 1,
          films: [
            {
              id: 'tt9408201',
              title: 'Luzes do Porto',
              kind: 'show',
              airing: {
                date: '2026-11-23',
                season: 1,
                number: 2,
                airsAt: null,
              },
            },
          ],
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const row = await within(canvasElement).findByRole('region', {
      name: 'Próximos episódios',
    })
    const show = within(row).getByRole('link', { name: /T1:E2, 23 nov/ })
    await expect(show).toHaveAttribute('href', '/serie/tt9408201')
    await expect(show).toHaveTextContent('23 nov')
  },
}
