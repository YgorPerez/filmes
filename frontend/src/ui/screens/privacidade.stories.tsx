import type { Meta, StoryObj } from '@storybook/react-vite'
import { PrivacyPolicy } from '../privacy-policy'
import { onScreen } from './screen.fixture'

// `/privacidade`, the privacy policy (#2532), in the light bar it has for
// anyone.

export default {
  title: 'Screens/Privacidade',
  component: PrivacyPolicy,
  ...onScreen('/privacidade', 'none'),
} satisfies Meta<typeof PrivacyPolicy>

export const Web: StoryObj<typeof PrivacyPolicy> = {}
