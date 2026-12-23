import type { Meta, StoryObj } from '@storybook/react-vite'
import { YOU_BACK } from '../dates'
import { ProfileHistory } from '../history'
import {
  FollowButton,
  ProfileFavorites,
  ProfileLists,
  ProfileScreen,
} from '../profile'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import {
  FAVORITES,
  HISTORY,
  LIST,
  SAMPLE_PROFILE,
} from './social-samples.fixture'

// `/u/$handle`, Olga's Perfil as Bruno sees it (#594): her Favoritos,
// Listas and Histórico, and Seguir, in Bruno's shell under Amigos.

export default {
  title: 'Screens/Perfil',
  component: ProfileScreen,
  ...onScreen(`/u/${SAMPLE_PROFILE.handle}`, 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle={SAMPLE_PROFILE.handle}>
      <ProfileScreen {...args} />
    </PublicShell>
  ),
  args: {
    back: { href: '/amigos', label: 'Amigos' },
    profile: SAMPLE_PROFILE,
    history: (
      <ProfileHistory
        handle={SAMPLE_PROFILE.handle}
        history={{
          items: HISTORY,
          counts: { films: 214, viewings: 231, shows: 6 },
          more: false,
        }}
      />
    ),
    favorites: <ProfileFavorites favorites={FAVORITES} />,
    lists: (
      <ProfileLists
        lists={[LIST]}
        href={(list) => `/u/${SAMPLE_PROFILE.handle}/lista/${list.id}`}
      />
    ),
    follow: (
      <>
        <p className="text-body-m text-fg-2">Agindo como {STORY_OWNER.name}</p>
        <FollowButton
          handle={SAMPLE_PROFILE.handle}
          name={SAMPLE_PROFILE.name}
          following={false}
        />
      </>
    ),
  },
} satisfies Meta<typeof ProfileScreen>

export const Web: StoryObj<typeof ProfileScreen> = {}

/** Bruno's own: the way back is Você, and his links take Seguir's place. */
export const Own: StoryObj<typeof ProfileScreen> = {
  args: {
    back: YOU_BACK,
    profile: { ...SAMPLE_PROFILE, handle: STORY_OWNER.person, name: 'Bruno' },
    own: true,
    follow: undefined,
  },
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle={STORY_OWNER.person}>
      <ProfileScreen {...args} />
    </PublicShell>
  ),
}
