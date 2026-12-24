import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { GroupStatsScreen } from '../stats-group'
import { GROUP_STATS } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/estatisticas/grupo?p=bruno,iara`, the Estatísticas of Bruno and Iara
// together (#623): their Sessões, who pulled the choice, the Satisfação.

export default {
  title: 'Screens/EstatisticasGrupo',
  component: GroupStatsScreen,
  ...onScreen('/estatisticas/grupo?p=bruno,iara'),
  args: {
    year: null,
    slugs: ['bruno', 'iara'],
    page: GROUP_STATS,
    viewer: STORY_OWNER.person,
  },
} satisfies Meta<typeof GroupStatsScreen>

/** Compatibilidade is a row per pair, not a grid that says each twice
 * (#2835). */
export const Web: StoryObj<typeof GroupStatsScreen> = {
  play: async ({ canvasElement }) => {
    const pairs = within(
      within(canvasElement).getByRole('region', { name: 'Compatibilidade' }),
    ).getAllByRole('listitem')
    await expect(pairs).toHaveLength(1)
    await expect(pairs[0]).toHaveTextContent('Você e Iara72% · 2 títulos')
  },
}
