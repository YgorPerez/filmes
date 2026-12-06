// What an entry of the Diário says (#594, #602): the day, the Nota and a
// rewatch; one she does not remember; the Resenha, folded with a Spoiler.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { DiaryEntryJson } from '@filmes/engine'
import { expect, userEvent, within } from 'storybook/test'
import { DiaryEntryMeta, DiaryEntryWriteup } from './diary-entry-text'
import { PROFILE } from './profile.copy'

const ENTRY: DiaryEntryJson = {
  id: '2026-11-20-1',
  author: 'ana',
  film: 'tt9000101',
  title: 'O Farol de Areia',
  watched: '2026-11-18',
  rating: 9,
  rewatched: true,
  writeup: 'O farol no fim.\n\nE a areia, que não para.',
  spoiler: false,
  visibility: 'public',
  created: '2026-11-20',
  factId: 'diario:2026-11-20-1',
}

function Entry({ entry }: { entry: DiaryEntryJson }) {
  return (
    <div className="flex flex-col gap-xs">
      <DiaryEntryMeta entry={entry} />
      <DiaryEntryWriteup entry={entry} />
    </div>
  )
}

const meta = {
  component: Entry,
  args: { entry: ENTRY },
} satisfies Meta<typeof Entry>

export default meta

type Story = StoryObj<typeof meta>

export const Whole: Story = {}

export const Forgotten: Story = {
  args: { entry: { ...ENTRY, watched: null, rating: null, rewatched: false } },
}

export const Spoiler: Story = {
  args: { entry: { ...ENTRY, spoiler: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('O farol no fim.')).not.toBeVisible()
    await userEvent.click(canvas.getByText(PROFILE.diary.spoiler))
    await expect(canvas.getByText('O farol no fim.')).toBeVisible()
  },
}
