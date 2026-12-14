// What a watch says on its page (#594, #602, #1744): the day, the Nota and
// a rewatch; one she does not remember; what she thought, folded with a
// Spoiler.
import type { HistoryItem } from '@filmes/engine'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { WatchMeta, WatchText } from './history-watch-text'
import { historyCard } from './history.fixture'
import { PROFILE } from './profile.copy'

const WATCH = historyCard('diario:farol', 'tt9000101', 'O Farol de Areia', {
  rating: 9,
  rewatch: true,
  text: 'O farol no fim.\n\nE a areia, que não para.',
  target: 'diary:2026-11-20-1',
})

function Watch({ watch }: { watch: HistoryItem }) {
  return (
    <div className="flex flex-col gap-xs">
      <WatchMeta watch={watch} />
      <WatchText watch={watch} />
    </div>
  )
}

const meta = {
  component: Watch,
  args: { watch: WATCH },
} satisfies Meta<typeof Watch>

export default meta

type Story = StoryObj<typeof meta>

export const Whole: Story = {}

export const Forgotten: Story = {
  args: { watch: { ...WATCH, day: null, rating: null, rewatch: false } },
}

export const Spoiler: Story = {
  args: { watch: { ...WATCH, spoiler: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('O farol no fim.')).not.toBeVisible()
    await userEvent.click(canvas.getByText(PROFILE.watch.spoiler))
    await expect(canvas.getByText('O farol no fim.')).toBeVisible()
  },
}
