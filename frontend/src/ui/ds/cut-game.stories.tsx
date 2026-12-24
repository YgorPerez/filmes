import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { CUT_HINT_MS, cutIdle } from '@filmes/finder/cut-game'
import { CutGame } from './cut-game'
import { dark } from './theme-decorators'

// A fixed clock: the marker stays where the story puts it.
let clock = 0
let best = 0

const meta = {
  title: 'Design system/CutGame',
  component: CutGame,
  args: {
    now: () => clock,
    record: {
      read: () => best,
      write: (record) => {
        best = record
      },
    },
  },
  parameters: { axe: true },
  decorators: [
    (Story) => (
      <div data-cut-area className="grid w-80 place-items-center p-6">
        <Story />
      </div>
    ),
    dark,
  ],
  beforeEach: () => {
    clock = 0
    best = 0
  },
} satisfies Meta<typeof CutGame>

export default meta

type Story = StoryObj<typeof meta>

/** Before the hint is due: nothing but its room. */
export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText('Toque para jogar')).toBeNull()
    await expect(canvas.queryByText(/Acertar o corte/)).toBeNull()
  },
}

/** Five seconds into the wait, the hint. It is a button of its own, so a
 * keyboard or a screen reader finds it; its press starts the game. */
export const Hint: Story = {
  args: { kept: cutIdle(-CUT_HINT_MS, 0) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      await canvas.findByRole('button', { name: 'Toque para jogar' }),
    ).toBeVisible()
  },
}

/** The press that starts the game is not scored; two hits in the middle
 * raise the streak and the record; a miss at the edge starts over and the
 * record stays. */
export const Streak: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.keyboard(' ')
    const prompt = await canvas.findByText(/Toque ou Espaço/)
    await expect(prompt).toBeVisible()
    clock = 750
    await userEvent.keyboard(' ')
    await expect(
      canvas.getByText('Acertou! · Sequência 1 · Recorde 1'),
    ).toBeVisible()
    clock = 750 + 2550
    await userEvent.click(canvas.getByText(/Acertou!/))
    await expect(
      canvas.getByText('Acertou! · Sequência 2 · Recorde 2'),
    ).toBeVisible()
    clock += 2167 / 4
    await userEvent.keyboard(' ')
    await expect(
      canvas.getByText('Errou! · Sequência 0 · Recorde 2'),
    ).toBeVisible()
    await expect(canvas.queryByRole('status')).toBeNull()
  },
}
