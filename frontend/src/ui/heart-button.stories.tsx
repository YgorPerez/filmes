// The Curtida of an item (#602): to heart, hearted, her own item (only the
// count) and nobody logged in.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HeartButton } from './heart-button'

const meta = {
  component: HeartButton,
  args: {
    target: 'diary:2026-11-20-1',
    hearts: 3,
    hearted: false,
    state: 'can',
    back: '/u/ana/diario/2026-11-20-1',
  },
} satisfies Meta<typeof HeartButton>

export default meta

type Story = StoryObj<typeof meta>

export const ToHeart: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: /Curtir · 3 curtidas/,
      }),
    ).toHaveAttribute('aria-pressed', 'false')
  },
}

export const Hearted: Story = {
  args: { hearted: true, hearts: 1 },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: /Curtiu · 1 curtida/ }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

/** Her own item: no one hearts what is hers. */
export const Own: Story = { args: { state: 'own' } }

export const SignedOut: Story = { args: { state: 'signed-out', hearts: 0 } }
