import type { Meta, StoryObj } from '@storybook/react-vite'
import { ClaimLanding } from '../login'
import { onScreen } from './screen.fixture'

// `/reivindicar`, the page a Link de reivindicação opens (#521): Iara's name
// and the Google sign-in that makes her account hers.

export default {
  title: 'Screens/Reivindicar',
  component: ClaimLanding,
  ...onScreen('/reivindicar?chave=abc123', 'none'),
  args: {
    chave: 'abc123',
    link: { status: 'valid', person: 'iara', name: 'Iara' },
    refusal: undefined,
  },
} satisfies Meta<typeof ClaimLanding>

export const Web: StoryObj<typeof ClaimLanding> = {}

/** A link that was already used. */
export const Closed: StoryObj<typeof ClaimLanding> = {
  args: { link: { status: 'used' } },
}

/** Another claim of the same account went first. */
export const Changed: StoryObj<typeof ClaimLanding> = {
  args: { refusal: 'mudou' },
}
