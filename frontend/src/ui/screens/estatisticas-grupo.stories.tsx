import type { Meta, StoryObj } from '@storybook/react-vite'
import { GroupStatsScreen } from '../stats'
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

export const Web: StoryObj<typeof GroupStatsScreen> = {}
