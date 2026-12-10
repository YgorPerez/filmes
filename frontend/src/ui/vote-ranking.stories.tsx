// Her Ordem (#379): the sim films with the tape and the handle, the one
// she wants most first, and the sheet with its Não.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { VOTES } from './session-votes.copy'
import { GUEST_FILMS, IARA_SEES } from './session-votes.fixture'
import { moved } from './vote-order'
import { VoteRanking } from './vote-ranking'

function Ranking({ sending = false }: { sending?: boolean }) {
  const [films, setFilms] = useState(GUEST_FILMS)
  return (
    <form className="flex flex-col gap-lg">
      <VoteRanking
        films={films}
        people={IARA_SEES}
        sending={sending}
        move={(from, to) => setFilms((f) => moved(f, from, to))}
        drop={(id) => setFilms((f) => f.filter((film) => film.id !== id))}
        back={() => undefined}
      />
    </form>
  )
}

const meta = {
  component: Ranking,
  // The link's page column, as `routes/participar.tsx` lays it out.
  decorators: [
    (Story) => (
      <div className="min-h-dvh bg-canvas">
        <main className="mx-auto flex w-full max-w-[640px] flex-col gap-xl px-2xl py-3xl max-[480px]:px-lg">
          <Story />
        </main>
      </div>
    ),
  ],
} satisfies Meta<typeof Ranking>

export default meta

type Story = StoryObj<typeof meta>

export const Order: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // One title, the page's: no heading of its own (#1457).
    await expect(canvas.queryByRole('heading')).toBeNull()
    await expect(
      canvasElement.ownerDocument.activeElement?.textContent,
    ).toContain(VOTES.rankHint.touch)
    canvas
      .getByRole('button', { name: VOTES.rankMove('Noite de Estreia', 3, 3) })
      .focus()
    await userEvent.keyboard('{ArrowUp}')
    await expect(
      canvas.getByRole('button', {
        name: VOTES.rankMove('Noite de Estreia', 2, 3),
      }),
    ).toBeVisible()
  },
}

/** The arrows move a film one step with a tap, no drag (#1298); the
 * first row has no way up. */
export const Steps: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: VOTES.rankUp('Noite de Estreia') }),
    )
    await expect(
      canvas.getByRole('button', {
        name: VOTES.rankMove('Noite de Estreia', 2, 3),
      }),
    ).toBeVisible()
    const [first] = canvas.getAllByRole('button', { name: /^Subir / })
    await expect(first).toBeDisabled()
  },
}

/** The sheet of a film, opened from its row, with the swipe's não. */
export const Sheet: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: '2. Pequenos Milagres' }),
    )
    const page = within(canvasElement.ownerDocument.body)
    await expect(page.getByRole('button', { name: VOTES.rankNo })).toBeVisible()
  },
}

export const Sending: Story = { args: { sending: true } }
