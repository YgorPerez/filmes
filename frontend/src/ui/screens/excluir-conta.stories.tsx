import type { Meta, StoryObj } from '@storybook/react-vite'
import { AccountDeletionScreen } from '../my-data'
import { onScreen } from './screen.fixture'

// `/meu-gosto/excluir-conta`, Excluir minha conta (#606): what goes with
// Bruno (Lia, whom only he keeps), until when the backups have him, and his
// handle typed to confirm.

export default {
  title: 'Screens/ExcluirConta',
  component: AccountDeletionScreen,
  ...onScreen('/meu-gosto/excluir-conta'),
  args: {
    deletion: { handle: 'bruno', people: ['Lia'], backupsUntil: '2027-01-20' },
  },
} satisfies Meta<typeof AccountDeletionScreen>

export const Web: StoryObj<typeof AccountDeletionScreen> = {}
