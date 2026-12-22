import type { Meta, StoryObj } from '@storybook/react-vite'
import { FilmListScreen } from '../film-list'
import { Reactions } from '../profile'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { LIST, POSTERS, SAMPLE_REACTIONS } from './social-samples.fixture'

// `/u/$handle/lista/$id`, a public Lista of Olga's (#596): her films in
// order, with her notes, and the Curtidas and comments under it.

const path = `/u/${LIST.owner}/lista/${LIST.id}`

export default {
  title: 'Screens/PerfilLista',
  component: FilmListScreen,
  ...onScreen(path, 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle={LIST.owner}>
      <FilmListScreen {...args} />
    </PublicShell>
  ),
  args: {
    list: LIST,
    name: 'Olga',
    covers: POSTERS,
    viewer: 'other',
    reactions: (
      <Reactions
        data={{ ...SAMPLE_REACTIONS, target: `list:${LIST.id}` }}
        back={path}
      />
    ),
  },
} satisfies Meta<typeof FilmListScreen>

export const Web: StoryObj<typeof FilmListScreen> = {}
