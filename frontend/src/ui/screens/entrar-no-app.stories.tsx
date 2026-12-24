import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppReturn, AppSignIn } from '../app-sign-in'
import { onScreen } from './screen.fixture'

// The site's side of "Continuar com a minha Conta" (#3198): the confirmation, and where the return lands.

export default {
  title: 'Screens/Entrar no app',
  component: AppSignIn,
  ...onScreen('/oauth/authorize', 'none'),
  args: {
    name: 'Bruno',
    person: 'bruno',
    address: '/oauth/authorize',
    households: [],
  },
} satisfies Meta<typeof AppSignIn>

type Story = StoryObj<typeof AppSignIn>

/** A phone already in a Casa, or someone in none. */
export const Confirm: Story = {}

/** Her only Casa (#3199). */
export const OneHousehold: Story = {
  args: { households: [{ household: 'casa-moreira', name: 'Casa Moreira' }] },
}

export const PicksTheHousehold: Story = {
  args: {
    households: [
      { household: 'casa-da-praia', name: 'Casa da Praia' },
      { household: 'casa-moreira', name: 'Casa Moreira' },
    ],
  },
}

export const HouseholdsUnread: Story = { args: { households: null } }

export const Return: Story = { render: () => <AppReturn /> }
