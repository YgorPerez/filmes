// A film's Notas de conteúdo (#639): some yes, all no, and no data (nothing
// shows); then the fold that loads them when it opens.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ContentNotesList, ContentNotesSection } from './content-notes'
import {
  NOTES_ALL_NO,
  NOTES_NO_DATA,
  NOTES_SOME_YES,
} from './content-notes.fixture'

const meta = {
  component: ContentNotesList,
  args: { notes: NOTES_SOME_YES },
} satisfies Meta<typeof ContentNotesList>

export default meta

type Story = StoryObj<typeof meta>

export const SomeYes: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('list', { name: 'Contém' })).toBeVisible()
    await expect(canvas.getByText('Powered by DoesTheDogDie.com')).toBeVisible()
  },
}

export const AllNo: Story = { args: { notes: NOTES_ALL_NO } }

export const NoData: Story = {
  args: { notes: NOTES_NO_DATA },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}

/** The fold on a page: closed, then open with the notes loaded. */
export const Section: Story = {
  render: () => (
    <ContentNotesSection
      film={NOTES_SOME_YES.film}
      load={() => Promise.resolve(NOTES_SOME_YES)}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText('Notas de conteúdo'))
    await expect(
      await canvas.findByRole('list', { name: 'Contém' }),
    ).toBeVisible()
  },
}
