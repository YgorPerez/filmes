import type { Meta, StoryObj } from '@storybook/react-vite'
import { PrivacyPolicy } from '../privacy-policy'
import { ABOUT_BACK } from '../dates'
import { onScreen } from './screen.fixture'

// `/privacidade`, the privacy policy (#2532), in the light bar it has for
// anyone.

export default {
  title: 'Screens/Privacidade',
  component: PrivacyPolicy,
  ...onScreen('/privacidade', 'none'),
} satisfies Meta<typeof PrivacyPolicy>

export const Web: StoryObj<typeof PrivacyPolicy> = {}

/** Opened from Você by a Dono: the way back to it (#2837). */
export const SignedIn: StoryObj<typeof PrivacyPolicy> = {
  args: { back: ABOUT_BACK },
}
