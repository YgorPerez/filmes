// The form of one Diário entry (#593): a new one for the film she picked,
// and the edit of one, with Apagar folded under it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { DIARY } from './diary.copy'
import { DiaryEntryForm } from './diary-entry-form'

const meta = {
  component: DiaryEntryForm,
  args: { film: { id: 'tt9000101', title: 'O Farol de Areia (2012)' } },
} satisfies Meta<typeof DiaryEntryForm>

export default meta

type Story = StoryObj<typeof meta>

/** A new entry: today, no Nota, public, until she says otherwise. */
export const NewEntry: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: DIARY.save })).toBeVisible()
    await expect(canvas.getByLabelText(DIARY.public)).toBeChecked()
  },
}

/** An edit of a private entry with a spoiler Resenha and no day. */
export const Editing: Story = {
  args: {
    film: undefined,
    entry: {
      id: '2026-11-19-1',
      title: 'Maré Baixa',
      watched: null,
      rating: 8,
      rewatched: true,
      writeup: 'A maré leva o irmão no fim, e o filme não volta atrás.',
      spoiler: true,
      visibility: 'private',
    },
    cancelTo: '/diario',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByLabelText(DIARY.forgot)).toBeChecked()
    await userEvent.click(canvas.getByText(DIARY.remove))
    await expect(
      canvas.getByRole('button', { name: DIARY.removeSure }),
    ).toBeVisible()
  },
}
