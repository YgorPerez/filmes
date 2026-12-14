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
    // Each friend with the day, the Nota and the start of the Resenha.
    const items = within(
      block.getByRole('region', { name: 'Amigos que viram' }),
    ).getAllByRole('listitem')
    await expect(items.map((li) => li.textContent)).toEqual([
      expect.stringMatching(
        /^Caio viu · 15 nov 2026.*6 de 10.*Bonito, mas longo/u,
      ),
      expect.stringMatching(/^Beto reviu · 10 nov 2026.*9 de 10.*spoiler/u),
    ])
    await expect(
      within(items[1]!).getByRole('link', { name: 'Beto reviu' }),
    ).toHaveAttribute('href', '/u/beto/historico/2026-11-18-2')
    await expect(block.getByText('O farol apaga no fim.')).not.toBeVisible()
    await userEvent.click(block.getByText('Mostrar spoiler'))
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
    await expect(within(canvasElement).queryByText(/Média/u)).toBeNull()
  },
}

/** One friend, who does not remember the day: no day, and no average with
 * fewer than 2 Notas. */
export const OneFriendNoDay: Story = {
  args: {
    friends: {
      ...FRIENDS_WATCHED,
      average: null,
      friends: [
        {
          ...FRIENDS_WATCHED.friends[0]!,
          entry: { ...FRIENDS_WATCHED.friends[0]!.entry, watched: null },
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const block = within(canvasElement)
    await expect(block.queryByText(/Média/u)).toBeNull()
    await expect(block.getByRole('listitem').textContent).toMatch(
      /^Caio viu6 de 10/u,
    )
  },
}
