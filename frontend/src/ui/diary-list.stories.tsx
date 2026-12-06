// Her Diário's entries (#593): the day, the Nota, a Revisão, a private one,
// a Resenha, one folded behind "Mostrar spoiler", and the next page (#895).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { DIARY } from './diary.copy'
import { DiaryList, type DiaryListEntry } from './diary-list'

const ENTRIES: DiaryListEntry[] = [
  {
    id: '2026-11-20-1',
    film: 'tt9000101',
    title: 'O Farol de Areia',
    watched: '2026-11-18',
    rating: 9,
    rewatched: false,
    writeup:
      'Um filme pequeno que cresce no silêncio. A última meia hora, no farol, vale a noite.',
    spoiler: false,
    visibility: 'public',
  },
  {
    id: '2026-11-19-1',
    film: 'tt9000102',
    title: 'Maré Baixa',
    watched: null,
    rating: 7,
    rewatched: true,
    writeup: 'A maré leva o irmão no fim, e o filme não volta atrás.',
    spoiler: true,
    visibility: 'private',
  },
  {
    id: '2026-11-15-1',
    film: 'tt9001903',
    title: 'Fronteira II',
    watched: '2026-11-15',
    rating: null,
    rewatched: false,
    writeup: null,
    spoiler: false,
    visibility: 'public',
  },
]

const meta = {
  component: DiaryList,
  args: { entries: ENTRIES, total: ENTRIES.length },
} satisfies Meta<typeof DiaryList>

export default meta

type Story = StoryObj<typeof meta>

export const Entries: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('A maré leva o irmão', { exact: false }),
    ).not.toBeVisible()
    await userEvent.click(canvas.getByText(DIARY.showSpoiler))
    await expect(
      canvas.getByText('A maré leva o irmão', { exact: false }),
    ).toBeVisible()
  },
}

/** Editar opens the entry's form in its place. */
export const EditingOne: Story = {
  args: { editing: '2026-11-20-1' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('form', {
        name: DIARY.editing('O Farol de Areia'),
      }),
    ).toBeVisible()
  },
}

/** More entries than the page holds: the button asks for the next. */
export const More: Story = {
  args: { total: 45, more: { more: fn(), loading: false, failed: false } },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: DIARY.more }),
    )
    await expect(args.more?.more).toHaveBeenCalled()
  },
}

export const Empty: Story = { args: { entries: [], total: 0 } }
