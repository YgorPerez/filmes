// Nada agradou? on the swipe (#1586): her deck and her batch ended with
// no sim.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { VoteAsk } from './vote-ask'
import { VOTE_ASK } from './vote-ask.copy'

const meta = {
  component: VoteAsk,
  args: { moods: ['leve', 'pra rir', 'tenso', 'romântico'] },
  decorators: [
    (Story) => (
      <form>
        <Story />
      </form>
    ),
  ],
} satisfies Meta<typeof VoteAsk>

export default meta

type Story = StoryObj<typeof meta>

export const Asking: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: VOTE_ASK.title }),
    ).toBeVisible()
    // Option draws the chip over a transparent checkbox: the box is there,
    // its label is what shows.
    const leve = canvas.getByRole('checkbox', { name: 'leve' })
    await expect(leve).toBeEnabled()
    await expect(leve.closest('label')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: VOTE_ASK.send }),
    ).toBeEnabled()
  },
}

export const WithoutClimas: Story = {
  args: { moods: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('checkbox')).toBeNull()
  },
}
