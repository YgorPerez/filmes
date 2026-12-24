import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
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
    dark,
    (Story) => (
      <div data-cut-area className="grid place-items-center p-6">
        <Story />
      </div>
    ),
  ],
  beforeEach: () => {
    clock = 0
    best = 0
  },
} satisfies Meta<typeof CutGame>

export default meta

type Story = StoryObj<typeof meta>

/** Before the first cut: the prompt, the ruler and the target. */
export const Waiting: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(/Toque ou Espaço/),
    ).toBeVisible()
  },
}

/** Two hits in the middle raise the streak and the record; a miss at the
 * edge starts over and the record stays. */
export const Streak: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText(/Toque ou Espaço/)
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
