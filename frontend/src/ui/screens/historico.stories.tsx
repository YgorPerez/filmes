import type { Meta, StoryObj } from '@storybook/react-vite'
import { HistoryScreen } from '../history'
import { onScreen } from './screen.fixture'
import { HISTORY } from './social-samples.fixture'

// `/historico`, Bruno's Histórico (#1743): every watch, newest first, from
// the app, his Letterboxd and a Sessão.

export default {
  title: 'Screens/Historico',
  component: HistoryScreen,
  ...onScreen('/historico'),
  args: {
    history: {
      items: HISTORY.map((watch) => ({ ...watch, editable: true })),
      total: HISTORY.length,
      more: false,
    },
  },
} satisfies Meta<typeof HistoryScreen>

export const Web: StoryObj<typeof HistoryScreen> = {}
