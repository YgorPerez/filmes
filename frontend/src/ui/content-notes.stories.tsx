// A film's Notas de conteúdo (#639): some yes, all no, and no data (nothing
// shows); then the fold that loads them when it opens.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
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

const load = fn(() => Promise.resolve(NOTES_SOME_YES))

export const SomeYes: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const has = canvas.getByRole('list', { name: 'Contém' })
    await expect(has).toBeVisible()
    // The theme, the site's own name for it and its votes.
    await expect(has).toHaveTextContent('um cachorro morre')
    await expect(has).toHaveTextContent('“a dog dies”')
    await expect(has).toHaveTextContent('12 sim, 2 não')
    // What it has not is behind a fold; the unclear is left out.
    await expect(canvas.getByText('Não tem (1)')).toBeVisible()
    await expect(
      canvas.getByRole('list', { name: 'Não tem', hidden: true }),
    ).toHaveTextContent('sustos')
    await expect(canvas.queryByText(/abuso sexual/u)).toBeNull()
    await expect(canvas.getByText('Powered by DoesTheDogDie.com')).toBeVisible()
  },
}

/** Every clear theme is a no: no Contém list. */
export const AllNo: Story = {
  args: { notes: NOTES_ALL_NO },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('list', { name: 'Contém' })).toBeNull()
    await expect(canvas.getByText('Não tem (2)')).toBeVisible()
  },
}

export const NoData: Story = {
  args: { notes: NOTES_NO_DATA },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}

/** The fold on a page: closed, then open with the notes loaded. */
export const Section: Story = {
  render: () => <ContentNotesSection film={NOTES_SOME_YES.film} load={load} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    load.mockClear()
    await expect(load).not.toHaveBeenCalled()
    const fold = canvas.getByText('Notas de conteúdo')
    await userEvent.click(fold)
    await expect(
      await canvas.findByRole('list', { name: 'Contém' }),
    ).toBeVisible()
    // It loads once: closing and opening again asks nothing.
    await userEvent.click(fold)
    await userEvent.click(fold)
    await expect(load).toHaveBeenCalledTimes(1)
    await expect(load).toHaveBeenCalledWith(NOTES_SOME_YES.film)
  },
}

const opened = (words: string) => async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  await userEvent.click(canvas.getByText('Notas de conteúdo'))
  await expect(await canvas.findByText(words)).toBeVisible()
}

/** Does the Dog Die does not know the film. */
export const SectionNoData: Story = {
  render: () => (
    <ContentNotesSection
      film={NOTES_NO_DATA.film}
      load={() => Promise.resolve(NOTES_NO_DATA)}
    />
  ),
  play: ({ canvasElement }) =>
    opened('O Does the Dog Die não conhece este filme.')(canvasElement),
}

/** The engine gave nothing. */
export const SectionUnavailable: Story = {
  render: () => (
    <ContentNotesSection
      film={NOTES_NO_DATA.film}
      load={() => Promise.resolve(null)}
    />
  ),
  play: ({ canvasElement }) =>
    opened('Não deu para carregar as notas de conteúdo.')(canvasElement),
}

/** The request failed. */
export const SectionFailed: Story = {
  render: () => (
    <ContentNotesSection
      film={NOTES_NO_DATA.film}
      load={() => Promise.reject(new Error('down'))}
    />
  ),
  play: ({ canvasElement }) =>
    opened('Não deu para carregar as notas de conteúdo.')(canvasElement),
}
