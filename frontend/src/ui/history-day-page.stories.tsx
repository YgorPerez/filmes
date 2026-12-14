// `/u/<handle>/historico/<kind>.<day>` (#1747): Ana's Letterboxd day as Carla
// sees it, with its Curtidas and comments; one without a day; her own day
// with her Histórico off the Perfil; and one an admin hid, as Ana sees it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import type { HistoryDay } from '@filmes/engine'
import { HistoryDayScreen } from './history-day-page'
import { dark } from './ds/theme-decorators'
import { historyCard } from './history.fixture'
import { PROFILE } from './profile.copy'
import { REACTIONS } from './reactions.copy'
import { REACTIONS_DATA } from './reactions.fixture'

const LETTERBOXD = {
  kind: 'letterboxd',
  name: 'Letterboxd de Ana',
  session: null,
} as const

const watched = (
  id: string,
  film: string,
  title: string,
  rating: number | null,
) =>
  historyCard(id, film, title, {
    day: '2023-03-12',
    recorded: '2026-11-18',
    source: LETTERBOXD,
    rating,
  })

const DAY: HistoryDay = {
  id: 'letterboxd.2023-03-12',
  target: 'imports:ana.letterboxd.2023-03-12',
  source: LETTERBOXD,
  day: '2023-03-12',
  recorded: '2026-11-18',
  watches: [
    watched('letterboxd:a1', 'tt9000101', 'O Farol de Areia', 9),
    watched('letterboxd:a2', 'tt9000102', 'As Horas Lentas', null),
    watched('letterboxd:a3', 'tt9000303', 'Rio Abaixo', 6),
  ],
  visibility: 'public',
}

const meta = {
  component: HistoryDayScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    author: { handle: 'ana', name: 'Ana' },
    day: DAY,
    reactions: REACTIONS_DATA,
  },
} satisfies Meta<typeof HistoryDayScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Public: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ana viu 3 filmes' }),
    ).toBeVisible()
    await expect(page.getByText(/pelo Letterboxd/u)).toBeVisible()
    // Each film goes to its own watch's page.
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia' }),
    ).toHaveAttribute('href', '/u/ana/historico/letterboxd%3Aa1')
    await expect(
      page.getByRole('region', { name: REACTIONS.title }),
    ).toBeVisible()
  },
}

export const WithoutDay: Story = {
  args: { day: { ...DAY, id: 'letterboxd.r2026-11-18', day: null } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/sem dia, entraram em/u),
    ).toBeVisible()
  },
}

export const Private: Story = {
  args: { day: { ...DAY, visibility: 'private' }, reactions: null },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(PROFILE.importDay.private)).toBeVisible()
    await expect(
      page.queryByRole('region', { name: REACTIONS.title }),
    ).toBeNull()
  },
}

export const Hidden: Story = {
  args: {
    day: { ...DAY, hidden: { on: '2026-11-22', reason: 'spam' } },
    reactions: { ...REACTIONS_DATA, viewer: 'ana', hearted: false },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/spam/u)).toBeVisible()
  },
}

export const Dark: Story = { decorators: [dark] }
