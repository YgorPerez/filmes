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
    await expect(
      canvas.getByRole('button', { name: 'Vimos T2E1 de Vila Serena' }),
    ).toBeVisible()
    await expect(canvas.getByText(SHOW_PROGRESS.together)).toBeVisible()
  },
}

/** After "Vimos": what it marked, with the undo. */
export const Marked: Story = {
  args: {
    done: { kind: 'marked', show: 'tt9050701', episodes: ['tt9050713'] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: SHOW_PROGRESS.undoLabel('Vila Serena'),
      }),
    ).toBeVisible()
  },
}
