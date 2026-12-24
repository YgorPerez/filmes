import type { Meta, StoryObj } from '@storybook/react-vite'
import { FollowListScreen } from '../profile'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { FOLLOWS } from './social-samples.fixture'

// `/u/$handle/seguidores`, who follows Olga (#599), newest
// first.

export default {
  title: 'Screens/Seguidores',
  component: FollowListScreen,
  ...onScreen('/u/olga/seguidores', 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle="olga">
      <FollowListScreen {...args} />
    </PublicShell>
  ),
  args: { side: 'followers', handle: 'olga', name: 'Olga', list: FOLLOWS },
} satisfies Meta<typeof FollowListScreen>

export const Web: StoryObj<typeof FollowListScreen> = {}
