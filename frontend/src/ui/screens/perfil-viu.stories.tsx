import type { Meta, StoryObj } from '@storybook/react-vite'
import { WatchedScreen } from '../film-list'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import {
  POSTERS,
  SAMPLE_REACTIONS,
  WATCHED_MARK,
} from './social-samples.fixture'

// `/u/$handle/viu/$film`, a film of Olga's "Já viu" (#1677): her Nota, the
// night of the Sessão, and the Curtidas and comments.

export default {
  title: 'Screens/PerfilViu',
  component: WatchedScreen,
  ...onScreen(`/u/olga/viu/${WATCHED_MARK.film}`, 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle="olga">
      <WatchedScreen {...args} />
    </PublicShell>
  ),
  args: {
    mark: WATCHED_MARK,
    cover: POSTERS[WATCHED_MARK.film] ?? null,
    viewer: { person: STORY_OWNER.person, admin: false },
    reactions: SAMPLE_REACTIONS,
  },
} satisfies Meta<typeof WatchedScreen>

export const Web: StoryObj<typeof WatchedScreen> = {}
