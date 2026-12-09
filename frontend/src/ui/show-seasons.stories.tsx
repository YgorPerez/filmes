// A show's seasons on its title page (#529): halfway through, with the
// next episode and "Marcar até aqui"; finished; with the answer of a
// marking and its undo; with no viewer; and with no episode in the
// Catálogo (#1042).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import {
  SHOW_PAGE_FINISHED,
  SHOW_PAGE_NO_EPISODES,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'
import { ShowSeasons } from './show-seasons'
import { SHOW_SEASONS } from './show-seasons.copy'

const meta = {
  component: ShowSeasons,
  args: { page: SHOW_PAGE_SAMPLE },
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-[720px] p-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ShowSeasons>

export default meta

type Story = StoryObj<typeof meta>

/** Lists each season’s episodes with title, year and runtime. */
const episodesOfEachSeason = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const first = screen.getByRole('list', { name: 'Temporada 1' })
  const items = within(first).getAllByRole('listitem')
  await expect(items).toHaveLength(2)
  await expect(items[0]!.textContent).toContain('T1E1')
  await expect(items[0]!.textContent).toContain('Plataforma 1')
  await expect(items[0]!.textContent).toContain('2015 · 29min')
  await expect(screen.getByRole('list', { name: 'Temporada 2' })).toBeTruthy()
}

/** Says where she stopped, the next episode, and marks the watched ones. */
const whereSheStopped = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByText(SHOW_SEASONS.next('T2E1', 'Linha Nova')),
  ).toBeTruthy()
  await expect(screen.getByText(SHOW_SEASONS.stopped('T1E2'))).toBeTruthy()
  await expect(screen.getAllByText(SHOW_SEASONS.watched)).toHaveLength(2)
}

/** Marks up to an episode for the viewer, coming back to this page. */
const marksUpToAnEpisode = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const formOf = (button: HTMLElement) =>
    Object.fromEntries(new FormData(button.closest('form')!))
  const button = screen.getByRole('button', {
    name: SHOW_SEASONS.markLabel('T2E1', 'Estação Norte'),
  })
  await expect(button.closest('form')!.getAttribute('action')).toBe(
    '/series/marcar',
  )
  await expect(formOf(button)).toEqual({
    pessoa: 'vera',
    serie: 'tt9050703',
    ate: 'tt9050733',
    voltar: 'titulo',
  })
  // An episode she already watched has nothing to mark.
  await expect(
    screen.queryByRole('button', {
      name: SHOW_SEASONS.markLabel('T1E1', 'Estação Norte'),
    }),
  ).toBeNull()
}

export const Halfway: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await episodesOfEachSeason(canvasElement)
    await whereSheStopped(canvasElement)
    await marksUpToAnEpisode(canvasElement)
    await expect(
      canvas.getByText(SHOW_SEASONS.next('T2E1', 'Linha Nova')),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', {
        name: SHOW_SEASONS.markLabel('T2E1', 'Estação Norte'),
      }),
    ).toBeVisible()
  },
}

export const Finished: Story = {
  args: { page: SHOW_PAGE_FINISHED },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(SHOW_SEASONS.finished('T2E1')),
    ).toBeVisible()
    await expect(
      within(canvasElement).queryByRole('button', { name: /^Marcar/u }),
    ).toBeNull()
  },
}

export const Marked: Story = {
  args: {
    done: { kind: 'marked', show: 'tt9050703', episodes: ['tt9050733'] },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Estação Norte: 1 episódio marcado.',
    )
    const undo = within(canvasElement).getByRole('button', {
      name: 'Desfazer o que marquei em Estação Norte',
    })
    await expect(
      Object.fromEntries(new FormData(undo.closest('form')!)),
    ).toEqual({
      pessoa: 'vera',
      serie: 'tt9050703',
      voltar: 'titulo',
      acao: 'desfazer',
      episodio: 'tt9050733',
    })
  },
}

export const NoViewer: Story = {
  args: { page: { ...SHOW_PAGE_SAMPLE, viewer: null } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('list', { name: 'Temporada 1' }),
    ).toBeVisible()
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

export const NoEpisodes: Story = {
  args: { page: SHOW_PAGE_NO_EPISODES },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(SHOW_SEASONS.noEpisodes)).toBeVisible()
    await expect(canvas.queryByText(/terminou/u)).toBeNull()
  },
}

/** Episodes listed, yet none seen and none next: still not finished
 * (#1042). */
export const NothingSeenNothingNext: Story = {
  args: {
    page: {
      ...SHOW_PAGE_SAMPLE,
      viewer: {
        ...SHOW_PAGE_SAMPLE.viewer!,
        progress: { watched: [], last: null, next: null },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText(/terminou/u)).toBeNull()
  },
}
