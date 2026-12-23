import type { Meta, StoryObj } from '@storybook/react-vite'
import { Terms } from '../terms'
import { ABOUT_BACK } from '../dates'
import { onScreen } from './screen.fixture'

// `/termos`, the Termos de uso (#2533), in the light bar it has for anyone.

export default {
  title: 'Screens/Termos',
  component: Terms,
  ...onScreen('/termos', 'none'),
} satisfies Meta<typeof Terms>

export const Web: StoryObj<typeof Terms> = {}

/** Opened from Você by a Dono: the way back to it (#2837). */
export const SignedIn: StoryObj<typeof Terms> = { args: { back: ABOUT_BACK } }
