import type { Meta, StoryObj } from '@storybook/react-vite'
import { TERMS } from '#/content/terms'
import { ConsentStep } from '../consent-step'
import { onScreen } from './screen.fixture'

// `/aceite`, the sign-up step (#2534): Bruno's new Conta declares he is 18
// or older and accepts the Termos and the Política, outside the app shell.

export default {
  title: 'Screens/Aceite',
  component: ConsentStep,
  ...onScreen('/aceite', 'none'),
  args: {
    step: {
      name: 'Bruno',
      missing: ['adult', 'terms', 'visibility'],
      terms: TERMS.version,
    },
    refused: false,
  },
} satisfies Meta<typeof ConsentStep>

export const Web: StoryObj<typeof ConsentStep> = {}
