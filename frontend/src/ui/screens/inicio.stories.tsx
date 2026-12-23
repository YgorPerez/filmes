import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import farolBackdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import { Home } from '../home'
import { STORY_SENDS } from '../card-marks.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { OPEN_SESSION, TOLD_SESSION } from './session-samples.fixture'
import { FILM_PAGE, SAMPLE_CARDS } from './title-samples.fixture'
// `home.tsx` loads this piece on its own; here it comes with the story, so no
// check waits for a file.
import '../home-latest'

// `/`, Início as a Dono reads it (#987): the recommendation, Pedir filme,
// her Prateleiras and what lives under Hoje. Bruno is past the guide and
// has no Sessão tonight.

/** Para você, whose first film brings the hero's synopsis and backdrop. */
const forYou = SAMPLE_CARDS.map((film, i) =>
  i === 0
    ? { ...film, synopsis: FILM_PAGE.synopsis!, backdrop: farolBackdrop }
    : film,
)

const rows = (from: number) => [
  ...SAMPLE_CARDS.slice(from),
  ...SAMPLE_CARDS.slice(0, from),
]

/** An open Sessão from before today. */
const STALE = {
  id: '2026-11-17-iara',
  date: '2026-11-17',
  attendees: ['bruno', 'iara'],
  tonight: null,
}

export default {
  title: 'Screens/Inicio',
  component: Home,
  ...onScreen('/'),
  args: {
    home: {
      person: STORY_OWNER.person,
      setup: null,
      latest: null,
      mcpUrl: null,
      today: '2026-11-20',
      covers: {},
      stale: [],
    },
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
    unfinished: [],
    toTell: '/sessoes?contar=1',
  },
} satisfies Meta<typeof Home>

type Story = StoryObj<typeof Home>

/** The page's velvet buttons: one, whatever else is on it. */
const velvets = (canvas: HTMLElement) =>
  [...canvas.querySelectorAll('main :is(a, button)[class~="bg-brand"]')].map(
    (button) => button.textContent,
  )

/** The recommendation is large and plays; Pedir filme is an outline. */
export const Web: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('link', { name: 'Assistir' }),
    ).toHaveAttribute('href', '/filme/tt9000101#continuar')
    await expect(velvets(canvasElement)).toEqual(['Assistir'])
    await expect(
      page.getByText('Sua primeira Sessão aparece aqui.'),
    ).toBeVisible()
    await expect(page.queryByRole('link', { name: /Para contar/ })).toBeNull()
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
    const sections = [
      ...canvasElement.querySelectorAll('main section, main > div > p'),
    ].map((section) => section.getBoundingClientRect())
    await expect(
      sections
        .slice(1)
        .map((box, i) => Math.round(box.top - sections[i]!.bottom)),
    ).toEqual([32, 32, 32, 32])
  },
}

/** With a Sessão tonight, its way back keeps the velvet (#1417). */
export const Tonight: Story = {
  args: {
    home: {
      person: STORY_OWNER.person,
      setup: null,
      latest: OPEN_SESSION,
      mcpUrl: null,
      today: OPEN_SESSION.date,
      covers: {},
      stale: [],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(velvets(canvasElement)).toEqual(['Voltar para a Sessão'])
  },
}

/** A Sessão waits for its Como foi: no empty box beside "Para contar". */
export const ToTell: Story = {
  args: {
    home: {
      person: STORY_OWNER.person,
      setup: null,
      latest: null,
      mcpUrl: null,
      today: '2026-11-20',
      covers: {},
      stale: [STALE],
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('link', { name: /Para contar/ }),
    ).toBeVisible()
    await expect(
      page.queryByText('Sua primeira Sessão aparece aqui.'),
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

/** No shelf came: with nothing to watch, Pedir filme takes the velvet. */
export const NoShelves: Story = {
  args: { shelves: Promise.resolve({ failed: true, shelves: [] }) },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(velvets(canvasElement)).toEqual(['Pedir filme']))
  },
}

/** Última Sessão, counted: what each one gave, in stars (#2965). */
export const Told: Story = {
  args: {
    home: {
      person: STORY_OWNER.person,
      setup: null,
      latest: TOLD_SESSION,
      mcpUrl: null,
      today: '2026-11-20',
      covers: {},
      stale: [],
      reactions: [
        {
          person: 'bruno',
          predicted: '8,3',
          rating: '6',
          reaction: null,
          comment: null,
        },
        {
          person: 'iara',
          predicted: null,
          rating: '9',
          reaction: null,
          comment: null,
        },
      ],
    },
  },
  play: async ({ canvas }) => {
    const [bruno, iara] = within(
      await canvas.findByRole('list', { name: 'O que cada um achou' }),
    ).getAllByRole('listitem')
    await expect(bruno).toHaveTextContent('Nota prevista para você: 4 de 5')
    await expect(bruno).toHaveTextContent('3 de 5 estrelas')
    await expect(iara).toHaveTextContent('4,5 de 5 estrelas')
  },
}
