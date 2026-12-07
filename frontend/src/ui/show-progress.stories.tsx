// Continuar assistindo (#520): the home's list, her page's with the
// finished shows, and the answer of a marking with its undo.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ShowProgress } from './show-progress'
import { SHOW_PROGRESS } from './show-progress.copy'
import { SHOWS } from './show-progress.fixture'

const meta = {
  component: ShowProgress,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  args: { shows: SHOWS, where: 'inicio' },
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-[720px] p-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ShowProgress>

export default meta

type Story = StoryObj<typeof meta>

/** The home: each show with its next episode and "Vi". */
export const Home: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('T2E1 a seguir')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Vi T2E1 de Vila Serena' }),
    ).toBeVisible()
  },
}

/** The sheet open: the episodes by season, on the next one. */
export const Sheet: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getAllByText(SHOW_PROGRESS.sheet)[0]!)
    await expect(
      canvas.getAllByRole('button', { name: SHOW_PROGRESS.markUpTo })[0],
    ).toBeVisible()
  },
}

/** Her page, with the shows she finished. */
export const PersonPage: Story = {
  args: { where: 'pessoa', finished: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Terminou em T2E1'),
    ).toBeVisible()
  },
}

/** After "Vi": what it marked, and the undo. */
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
