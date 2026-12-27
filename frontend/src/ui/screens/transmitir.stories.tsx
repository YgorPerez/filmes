import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { CastView } from '../cast-page'
import { onScreen } from './screen.fixture'

// `/transmitir` (#4030), which the app opens in Chrome: the title, the tap that
// casts it, and why it cannot. Its remote is in `controlar-tv.stories.tsx`.

export default {
  title: 'Screens/Transmitir',
  component: CastView,
  ...onScreen('/transmitir'),
  args: { name: 'O Farol de Maré', state: 'ready', start: fn() },
} satisfies Meta<typeof CastView>
type Story = StoryObj<typeof CastView>

export const Web: Story = {}

export const Episode: Story = {
  args: { name: 'Vila do Vento', code: 'T1E2' },
}

export const Looking: Story = { args: { state: 'looking' } }

export const NoChromecast: Story = { args: { state: 'no_device' } }

/** A browser that is not Chrome, or a Chrome that cannot cast. */
export const NotChrome: Story = { args: { state: 'no_cast' } }

export const NoHousehold: Story = { args: { state: 'no_household' } }

export const Over: Story = { args: { over: true } }
