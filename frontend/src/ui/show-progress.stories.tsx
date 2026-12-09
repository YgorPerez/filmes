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

/** Gives each show its next episode, and Vi posts it for the home. */
const nextEpisodeAndVi = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const fieldsOf = (form: HTMLFormElement) =>
    Object.fromEntries(new FormData(form))
  const rows = within(
    screen.getByRole('region', { name: SHOW_PROGRESS.title }),
  ).getAllByRole('listitem')
  await expect(rows).toHaveLength(2)
  const vila = within(rows[0]!)
  await expect(vila.getByText('T2E1 a seguir')).toBeTruthy()
  await expect(vila.getByText('Inverno')).toBeTruthy()
  const seen = vila.getByRole('button', { name: 'Vi T2E1 de Vila Serena' })
  await expect(fieldsOf(seen.closest('form')!)).toEqual({
    pessoa: 'bruno',
    serie: 'tt9050701',
    voltar: 'inicio',
    ate: 'tt9050713',
    agora: 'sim',
  })
  // The home lists no finished show.
  await expect(screen.queryByText(SHOW_PROGRESS.finished)).toBeNull()
}

/** Opens the sheet on the next episode, by season. */
const sheetOnTheNextEpisode = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const fieldsOf = (form: HTMLFormElement) =>
    Object.fromEntries(new FormData(form))
  const sheet = screen.getByRole('form', {
    name: SHOW_PROGRESS.sheetLabel('Vila Serena'),
  })
  const pick = within(sheet).getByLabelText(SHOW_PROGRESS.pick)
  await expect((pick as HTMLSelectElement).value).toBe('tt9050713')
  await expect(
    within(sheet)
      .getAllByRole('group')
      .map((g) => g.getAttribute('label')),
  ).toEqual(['Temporada 1', 'Temporada 2', 'Temporada 3'])
  await expect(fieldsOf(sheet as HTMLFormElement)).toMatchObject({
    voltar: 'pessoa',
    ate: 'tt9050713',
  })
}

/** Links each show, in progress or finished, to its page (#529). */
const showsLinked = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('link', { name: 'Vila Serena' }).getAttribute('href'),
  ).toBe('/serie/tt9050701')
  const finished = screen.getByRole('list', { name: SHOW_PROGRESS.finished })
  await expect(within(finished).getAllByRole('link')).toHaveLength(
    SHOWS.finished.length,
  )
}

/** Lists the finished shows on her page. */
const finishedShows = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const done = screen.getByRole('list', { name: SHOW_PROGRESS.finished })
  await expect(
    within(done).getByText('Estação Norte', { ignore: '[aria-hidden="true"]' }),
  ).toBeTruthy()
  await expect(within(done).getByText('Terminou em T2E1')).toBeTruthy()
}

/** Says what a marking did, and its undo takes out the episodes it marked. */
const markingAndUndo = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const status = screen.getByRole('status')
  await expect(
    within(status).getByText('Vila Serena: 2 episódios marcados.'),
  ).toBeTruthy()
  const undo = within(status).getByRole('button', {
    name: SHOW_PROGRESS.undoLabel('Vila Serena'),
  })
  const form = new FormData(undo.closest('form')!)
  await expect(form.get('acao')).toBe('desfazer')
  await expect(form.getAll('episodio')).toEqual(['tt9050711', 'tt9050712'])
}

/** The home: each show with its next episode and "Vi". */
export const Home: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('T2E1 a seguir')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Vi T2E1 de Vila Serena' }),
    ).toBeVisible()
    await nextEpisodeAndVi(canvasElement)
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
    await showsLinked(canvasElement)
    await finishedShows(canvasElement)
    await userEvent.click(
      within(canvasElement).getAllByText(SHOW_PROGRESS.sheet)[0]!,
    )
    await sheetOnTheNextEpisode(canvasElement)
  },
}

/** After "Vi": what it marked, and the undo. */
export const Marked: Story = {
  args: {
    done: {
      kind: 'marked',
      show: 'tt9050701',
      episodes: ['tt9050711', 'tt9050712'],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: SHOW_PROGRESS.undoLabel('Vila Serena'),
      }),
    ).toBeVisible()
    await markingAndUndo(canvasElement)
  },
}

/** A marking the engine refused. */
export const Refused: Story = {
  args: { done: { kind: 'refused', show: 'tt9050702' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      SHOW_PROGRESS.refused('O Vale Calado'),
    )
  },
}

/** An undo, of a show no longer in progress: no undo of its own. */
export const Undone: Story = {
  args: { done: { kind: 'undone', show: 'tt9999999' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status').textContent).toBe(
      SHOW_PROGRESS.undone(SHOW_PROGRESS.someShow),
    )
  },
}

/** No show in progress: nothing at all. */
export const Nothing: Story = {
  args: { shows: { ...SHOWS, watching: [] } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}
