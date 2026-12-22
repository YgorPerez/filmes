import type { Meta, StoryObj } from '@storybook/react-vite'
import { FollowListScreen } from '../profile'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { FOLLOWS } from './social-samples.fixture'

// `/u/$handle/seguindo`, whom Olga follows (#599), newest
// first.

export default {
  title: 'Screens/Seguindo',
  component: FollowListScreen,
  ...onScreen('/u/olga/seguindo', 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle="olga">
      <FollowListScreen {...args} />
    </PublicShell>
  ),
  args: { side: 'following', handle: 'olga', name: 'Olga', list: FOLLOWS },
} satisfies Meta<typeof FollowListScreen>

export const Web: StoryObj<typeof FollowListScreen> = {}
