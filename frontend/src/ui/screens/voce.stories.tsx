import type { Meta, StoryObj } from '@storybook/react-vite'
import { YouLanding } from '../you-landing'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/voce`, Você's landing (#987): Bruno's name, his record, his account and
// Sair, under the Você tab.

export default {
  title: 'Screens/Voce',
  component: YouLanding,
  ...onScreen('/voce'),
  args: {
    avatar: undefined,
    visibility: true,
    review: '/pessoas/bruno/retrospectiva/2026',
    name: STORY_OWNER.name,
    email: STORY_OWNER.email,
    handle: STORY_OWNER.person,
    stats: '/pessoas/bruno/estatisticas',
    admin: false,
    pushFailing: false,
  },
} satisfies Meta<typeof YouLanding>

export const Web: StoryObj<typeof YouLanding> = {}
