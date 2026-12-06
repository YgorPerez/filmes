// `/u/<handle>/diario/<id>` (#602): Ana's entry as Carla sees it, with
// its Curtidas and comments; with a Spoiler; her own private one; and one
// an admin hid, as Ana sees it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { DiaryEntryJson } from '@filmes/engine'
import { expect, within } from 'storybook/test'
import { DiaryEntryScreen } from './diary-entry-page'
import { REACTIONS_DATA } from './reactions.fixture'

const ENTRY: DiaryEntryJson = {
  id: '2026-11-20-1',
  author: 'ana',
  film: 'tt9000101',
  title: 'O Farol de Areia',
  watched: '2026-11-18',
  rating: 9,
  rewatched: true,
  writeup:
    'Um filme pequeno que cresce no silêncio.\n\nA última meia hora, no farol, vale a noite.',
  spoiler: false,
  visibility: 'public',
  created: '2026-11-20',
  factId: 'diario:2026-11-20-1',
}

const meta = {
  component: DiaryEntryScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    author: { handle: 'ana', name: 'Ana' },
    entry: ENTRY,
    reactions: REACTIONS_DATA,
  },
} satisfies Meta<typeof DiaryEntryScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Public: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: 'O Farol de Areia',
      }),
    ).toBeVisible()
  },
}

export const Spoiler: Story = {
  args: { entry: { ...ENTRY, spoiler: true } },
}

/** Her own private entry: no Curtidas, no comments. */
export const Private: Story = {
  args: { entry: { ...ENTRY, visibility: 'private' }, reactions: null },
}

export const Hidden: Story = {
  args: {
    entry: {
      ...ENTRY,
      hidden: { on: '2026-11-22', reason: 'spoiler sem aviso' },
    },
    reactions: { ...REACTIONS_DATA, viewer: 'ana', hearted: false },
  },
}
