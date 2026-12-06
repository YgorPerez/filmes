// "Amigos que viram" (#600): two Pessoas she follows, one with a Spoiler
// Resenha folded, and the average of their Notas; and nobody yet.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { FriendsWatched } from './friends-watched'
import { FRIENDS_WATCHED, NO_FRIENDS } from './friends-watched.fixture'

const meta = {
  component: FriendsWatched,
  args: { friends: FRIENDS_WATCHED },
} satisfies Meta<typeof FriendsWatched>

export default meta

type Story = StoryObj<typeof meta>

export const TwoFriends: Story = {
  play: async ({ canvasElement }) => {
    const block = within(canvasElement)
    await expect(block.getByText('Média dos amigos: 7,5 de 10')).toBeVisible()
    await expect(block.getByText('O farol apaga no fim.')).not.toBeVisible()
    await userEvent.click(block.getByText(/Resenha com spoiler/))
    await expect(block.getByText('O farol apaga no fim.')).toBeVisible()
  },
}

export const Nobody: Story = {
  args: { friends: NO_FRIENDS },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Ninguém que você segue registrou este filme.',
      ),
    ).toBeVisible()
  },
}
