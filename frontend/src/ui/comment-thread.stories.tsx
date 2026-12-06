// The Comentários públicos of an item (#602): as Carla sees them (Editar
// and Apagar on hers), as the item's author (Apagar on all), her edit
// form open, an Oculto one, none, and nobody logged in.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { CommentThread } from './comment-thread'
import { REACTIONS } from './reactions.copy'
import { REACTIONS_DATA, comment } from './reactions.fixture'

const meta = {
  component: CommentThread,
  args: {
    target: REACTIONS_DATA.target,
    comments: REACTIONS_DATA.comments,
    total: REACTIONS_DATA.total,
    owner: 'ana',
    viewer: 'carla',
    back: '/u/ana/diario/2026-11-20-1',
  },
} satisfies Meta<typeof CommentThread>

export default meta

type Story = StoryObj<typeof meta>

export const Hers: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(REACTIONS.comments.remove))
    await expect(
      canvas.getByRole('button', { name: REACTIONS.comments.removeSure }),
    ).toBeVisible()
  },
}

/** The item's author removes any comment under it. */
export const ItemAuthor: Story = { args: { viewer: 'ana' } }

export const Editing: Story = {
  args: { editing: '2026-11-21-1' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('form', {
        name: REACTIONS.comments.editTitle,
      }),
    ).toBeVisible()
  },
}

/** Oculto by an admin: its author still sees it, with the notice. */
export const Hidden: Story = {
  args: {
    viewer: 'beto',
    comments: [comment({ hidden: { on: '2026-11-22', reason: 'spam' } })],
    total: 1,
  },
}

export const Empty: Story = { args: { comments: [], total: 0 } }

export const SignedOut: Story = { args: { viewer: null } }
