// A file name in a narrow column: the import's files and the queue's Nota
// lines (#1363).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { Breakable } from './breakable'

const meta = {
  component: Breakable,
  args: { text: 'Nota 8 no CSV minhas_notas_do_letterboxd-2024.csv' },
  decorators: [
    (Story) => (
      <div className="w-[180px] rounded-card border border-rule bg-surface p-lg font-display text-row-title">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Breakable>

export default meta

type Story = StoryObj<typeof meta>

/** The name wraps after a separator, each part whole, the text the same. */
export const AtSeparators: Story = {
  play: async ({ canvasElement }) => {
    const text = canvasElement.querySelector('span')!
    await expect(text.textContent).toBe(
      'Nota 8 no CSV minhas_notas_do_letterboxd-2024.csv',
    )
    await expect(text.querySelectorAll('wbr').length).toBe(5)
  },
}
