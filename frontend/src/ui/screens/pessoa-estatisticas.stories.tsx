import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { STATS } from '@filmes/finder/stats-words'
import { smallTapTargets } from '#/platform/storybook/tap-targets'
import { StatsScreen } from '../stats'
import { BRUNO_STATS } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/pessoas/bruno/estatisticas`, Bruno's own Estatísticas of all time
// (#620), reached from Você.

export default {
  title: 'Screens/PessoaEstatisticas',
  component: StatsScreen,
  ...onScreen('/pessoas/bruno/estatisticas'),
  args: {
    slug: STORY_OWNER.person,
    own: true,
    page: BRUNO_STATS,
    kind: 'films',
  },
} satisfies Meta<typeof StatsScreen>

/** Every row that opens a film is 44px, the ones behind a bar too (#2835). */
export const Web: StoryObj<typeof StatsScreen> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement).getByRole('main')
    await expect(smallTapTargets(page)).toEqual([])
  },
}

/** Films and Séries together: both switches are tracks with their words
 * inside, never a 6px one with the words spilling out (#2835). */
export const Tudo: StoryObj<typeof StatsScreen> = {
  args: { kind: 'all' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const kinds = canvas.getByRole('navigation', { name: STATS.kinds.label })
    await expect(kinds.getBoundingClientRect().width).toBeGreaterThan(300)
    const views = await canvas.findByRole('radiogroup', {
      name: STATS.toggleLabel,
    })
    await expect(views.getBoundingClientRect().width).toBeGreaterThan(300)
  },
}
