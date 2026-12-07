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

export const Halfway: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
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
