// `/u/<handle>/historico/<id>` (#602, #1744): Ana's watch as Carla sees it, with
// its Curtidas and comments; with a Spoiler; her own private one; and one
// an admin hid, as Ana sees it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HistoryWatchScreen, HistoryWatchSkeleton } from './history-watch-page'
import { dark } from './ds/theme-decorators'
import { historyCard } from './history.fixture'
import { PROFILE } from './profile.copy'
import { REACTIONS } from './reactions.copy'
import { REACTIONS_DATA } from './reactions.fixture'

const WATCH = historyCard('diario:farol', 'tt9000101', 'O Farol de Areia', {
  rating: 9,
  rewatch: true,
  text: 'Um filme pequeno que cresce no silêncio.\n\nA última meia hora, no farol, vale a noite.',
  target: 'diary:2026-11-20-1',
})

const meta = {
  component: HistoryWatchScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    author: { handle: 'ana', name: 'Ana' },
    watch: WATCH,
    reactions: REACTIONS_DATA,
  },
} satisfies Meta<typeof HistoryWatchScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Public: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'O Farol de Areia' }),
    ).toBeVisible()
    // The way back is her Perfil, at the entry.
    await expect(
      page.getByRole('link', { name: 'Histórico de Ana' }),
    ).toHaveAttribute('href', '/u/ana#historico')
    await expect(page.getByText(/cresce no silêncio/u)).toBeVisible()
    // A visitor's title is not a link.
    await expect(
      page.queryByRole('link', { name: 'O Farol de Areia' }),
    ).toBeNull()
  },
}

/** The Moderação's notice over the comments and its slot on each one. */
export const WithModeration: Story = {
  args: {
    notice: <p>aviso da moderação</p>,
    moderation: (said) => <span>moderar {said.name}</span>,
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('aviso da moderação')).toBeVisible()
    await expect(page.getByText('moderar Beto')).toBeVisible()
  },
}

/** As a logged-in Pessoa sees it (#1039): the poster and the title open
 * the film's page. */
export const Linked: Story = {
  args: {
    linked: true,
    cover:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"><rect width="2" height="3" fill="%23345"/></svg>',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'O Farol de Areia' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    // The title, and the poster beside it.
    await expect(
      canvasElement.querySelectorAll('a[href="/filme/tt9000101"]'),
    ).toHaveLength(2)
  },
}

export const Spoiler: Story = {
  args: { watch: { ...WATCH, spoiler: true } },
}

/** Her own private entry: no Curtidas, no comments. */
export const Private: Story = {
  args: { watch: { ...WATCH, visibility: 'private' }, reactions: null },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(PROFILE.entry.private)).toBeVisible()
    await expect(
      page.queryByRole('region', { name: REACTIONS.title }),
    ).toBeNull()
  },
}

export const Hidden: Story = {
  args: {
    watch: {
      ...WATCH,
      hidden: { on: '2026-11-22', reason: 'spoiler sem aviso' },
    },
    reactions: { ...REACTIONS_DATA, viewer: 'ana', hearted: false },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/spoiler sem aviso/u),
    ).toBeVisible()
  },
}

/** While it loads: the screen's own shape, no spinner. */
export const Loading: Story = {
  render: () => <HistoryWatchSkeleton />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy]')).toBeTruthy()
  },
}

export const Dark: Story = { decorators: [dark] }
