import type { Meta, StoryObj } from '@storybook/react-vite'
import { SettingsLanding, YouLanding } from '../you-landing'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/voce`, Você's landing (#987): Bruno's face and name, a row for each of
// his pages and Sair, under the Você tab; and Ajustes (#2972), as an admin
// sees it.

export default {
  title: 'Screens/Voce',
  component: YouLanding,
  ...onScreen('/voce'),
  args: {
    avatar: undefined,
    profile: true,
    name: STORY_OWNER.name,
    email: STORY_OWNER.email,
    handle: STORY_OWNER.person,
    stats: '/pessoas/bruno/estatisticas',
  },
} satisfies Meta<typeof YouLanding>

export const Web: StoryObj<typeof YouLanding> = {}

/** Iara's profile, opened by Bruno (#3677): no e-mail. */
export const Borrowed: StoryObj<typeof YouLanding> = {
  args: {
    name: 'Iara',
    email: undefined,
    handle: 'iara',
    stats: '/pessoas/iara/estatisticas',
  },
}

export const Settings: StoryObj<typeof YouLanding> = {
  ...onScreen('/voce/ajustes'),
  render: () => (
    <SettingsLanding handle={STORY_OWNER.person} admin pushFailing={false} />
  ),
}
