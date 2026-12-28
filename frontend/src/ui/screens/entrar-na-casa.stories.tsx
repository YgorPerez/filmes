import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { HouseholdInviteScreen, JoinedScreen } from '../household-invite'
import { onScreen } from './screen.fixture'

// `/entrar-na-casa`, the page a Link da Casa opens (#3205).

export default {
  title: 'Screens/Entrar na Casa',
  component: HouseholdInviteScreen,
  ...onScreen('/entrar-na-casa', 'none'),
  args: {
    invite: { name: 'Casa do Bruno', signedIn: false, leaves: false },
    enter: fn(),
    retry: fn(),
  },
} satisfies Meta<typeof HouseholdInviteScreen>

type Story = StoryObj<typeof HouseholdInviteScreen>

export const Web: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Casa do Bruno',
    )
    await userEvent.click(
      canvas.getByRole('button', { name: 'Entrar na Casa' }),
    )
    await expect(args.enter).toHaveBeenCalledOnce()
  },
}

/** The browser is in another Casa. */
export const Leaves: Story = {
  args: { invite: { name: 'Casa do Bruno', signedIn: false, leaves: true } },
}

/** The browser keeps its Conta, so there is nothing to enter. */
export const SignedIn: Story = {
  args: { invite: { name: 'Casa do Bruno', signedIn: true, leaves: false } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', { name: 'Entrar na Casa' }),
    ).toBeNull()
  },
}

/** On an Android phone, the app opens the link too (#3206). */
export const InTheApp: Story = {
  args: { app: '#abrir-no-app' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Abrir no Finder' }),
    ).toHaveAttribute('href', '#abrir-no-app')
  },
}

/** The link is still being read (#3737). */
export const Opening: Story = {
  args: { invite: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Abrindo a página',
    )
  },
}

/** Once in, Finder on the TV or going on (#4027). */
export const Joined: Story = {
  render: () => <JoinedScreen />,
}

export const Closed: Story = { args: { invite: null, refused: 'closed' } }

export const Failed: Story = { args: { invite: null, refused: 'failed' } }
