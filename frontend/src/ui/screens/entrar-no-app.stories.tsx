import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppReturn, AppSignIn } from '../app-sign-in'
import { onScreen } from './screen.fixture'

// The site's side of "Continuar com a minha Conta" (#3198): the confirmation, and where the return lands.

export default {
  title: 'Screens/Entrar no app',
  component: AppSignIn,
  ...onScreen('/oauth/authorize', 'none'),
  args: { name: 'Bruno', person: 'bruno', address: '/oauth/authorize' },
} satisfies Meta<typeof AppSignIn>

type Story = StoryObj<typeof AppSignIn>

export const Confirm: Story = {}

export const Return: Story = { render: () => <AppReturn /> }
