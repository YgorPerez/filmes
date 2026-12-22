import type { Meta, StoryObj } from '@storybook/react-vite'
import { OfflinePage } from '../offline-page'
import { onScreen } from './screen.fixture'

// The page the service worker shows with no network (#576), at whatever
// address the navigation was for.

export default {
  title: 'Screens/SemRede',
  component: OfflinePage,
  ...onScreen('/filmes', 'none'),
} satisfies Meta<typeof OfflinePage>

export const Web: StoryObj<typeof OfflinePage> = {}
