import type { Meta, StoryObj } from '@storybook/react-vite'
import { MyProfile } from '../my-profile-page'
import { onScreen } from './screen.fixture'
import { PLAYBACK_PROFILE } from './shared-household.fixture'

// `/voce/perfil`, Bruno's Avatar, his PIN and his theme (#2961).

export default {
  title: 'Screens/MeuPerfil',
  component: MyProfile,
  ...onScreen('/voce/perfil'),
  args: {
    profile: { person: 'bruno', name: 'Bruno', profile: PLAYBACK_PROFILE },
    other: false,
  },
} satisfies Meta<typeof MyProfile>

export const Web: StoryObj<typeof MyProfile> = {}

/** A keeper on the page of who she keeps, whose profile has a PIN. */
export const Kept: StoryObj<typeof MyProfile> = {
  args: {
    profile: {
      person: 'iara',
      name: 'Iara',
      avatar: 'fox',
      protected: true,
      profile: PLAYBACK_PROFILE,
    },
    other: true,
  },
}
