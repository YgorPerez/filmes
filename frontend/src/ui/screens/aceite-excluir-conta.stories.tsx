import type { Meta, StoryObj } from '@storybook/react-vite'
import { consentPath } from '#/content/paths'
import { AccountDeletionScreen } from '../my-data'
import { onScreen } from './screen.fixture'

// `/aceite/excluir-conta`, Excluir minha conta for a Conta that has not
// given the sign-up step (#2534): the same page as Meu gosto's, outside the
// app shell, going back to the step.

const BACK = { href: consentPath(), label: 'Voltar' }

export default {
  title: 'Screens/AceiteExcluirConta',
  component: AccountDeletionScreen,
  ...onScreen('/aceite/excluir-conta', 'none'),
  args: {
    deletion: { handle: 'bruno', people: [], backupsUntil: '2027-01-20' },
    back: BACK,
    cancel: BACK.href,
  },
} satisfies Meta<typeof AccountDeletionScreen>

export const Web: StoryObj<typeof AccountDeletionScreen> = {}
