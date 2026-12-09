// The Progresso da Casa (#526) on a Casa's page: its shows with "Vimos",
// and the answer of a marking with its undo.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HouseholdShows } from './household-shows'
import { SHOW_PROGRESS } from './show-progress.copy'
import { HOUSEHOLD_SHOWS } from './show-progress.fixture'

const meta = {
  component: HouseholdShows,
  args: { shows: HOUSEHOLD_SHOWS },
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-[720px] p-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HouseholdShows>

export default meta

type Story = StoryObj<typeof meta>

/** Each show with the Casa's next episode and "Vimos". */
export const Watching: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const seen = canvas.getByRole('button', {
      name: 'Vimos T2E1 de Vila Serena',
    })
    await expect(seen).toBeVisible()
    await expect(canvas.getByText(SHOW_PROGRESS.together)).toBeVisible()
    await expect(canvas.getByText(SHOW_PROGRESS.finished)).toBeVisible()
    // "Vimos" posts the next episode to the Casa, with no Pessoa.
    const form = seen.closest('form')!
    await expect(form).toHaveAttribute('action', '/casas/casa-do-bruno/series')
    await expect(Object.fromEntries(new FormData(form))).toEqual({
      serie: 'tt9050701',
      ate: 'tt9050713',
      agora: 'sim',
    })
  },
}

/** After "Vimos": what it marked, with the undo. */
export const Marked: Story = {
  args: {
    done: {
      kind: 'marked',
      show: 'tt9050701',
      episodes: ['tt9050712', 'tt9050713'],
    },
  },
  play: async ({ canvasElement }) => {
    const status = within(within(canvasElement).getByRole('status'))
    await expect(
      status.getByText('Vila Serena: 2 episódios marcados.'),
    ).toBeVisible()
    const undo = status.getByRole('button', {
      name: SHOW_PROGRESS.undoLabel('Vila Serena'),
    })
    await expect(undo).toBeVisible()
    // The undo takes its episodes back from the Casa.
    const form = undo.closest('form')!
    await expect(form).toHaveAttribute('action', '/casas/casa-do-bruno/series')
    await expect([...new FormData(form)]).toEqual([
      ['serie', 'tt9050701'],
      ['acao', 'desfazer'],
      ['episodio', 'tt9050712'],
      ['episodio', 'tt9050713'],
    ])
  },
}

/** A Casa with no show has no section. */
export const NoShow: Story = {
  args: { shows: { household: 'casa-do-bruno', watching: [], finished: [] } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}
