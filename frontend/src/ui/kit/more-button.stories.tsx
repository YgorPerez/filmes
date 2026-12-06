// The foot of a list that grows as it scrolls (#894): the button, while
// the page comes, and when it did not come.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { MoreButton } from './more-button'

const meta = {
  component: MoreButton,
  args: {
    more: { more: fn(), loading: false, failed: false },
    words: {
      more: 'Mais filmes',
      loading: 'Carregando mais filmes…',
      failed: 'Não deu para trazer mais filmes.',
      retry: 'Tentar de novo',
    },
    onMore: fn(),
  },
} satisfies Meta<typeof MoreButton>

export default meta

type Story = StoryObj<typeof meta>

/** A tap asks for the page. */
export const Idle: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Mais filmes' }),
    )
    await expect(args.onMore).toHaveBeenCalledOnce()
  },
}

/** While the page comes, a tap asks nothing again. */
export const Loading: Story = {
  args: { more: { more: fn(), loading: true, failed: false } },
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole('button', {
      name: 'Carregando mais filmes…',
    })
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(button)
    await expect(args.onMore).not.toHaveBeenCalled()
  },
}

/** The page did not come: why, and the way to ask again. */
export const Failed: Story = {
  args: { more: { more: fn(), loading: false, failed: true } },
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status')).toHaveTextContent(
      'Não deu para trazer mais filmes.',
    )
    await userEvent.click(page.getByRole('button', { name: 'Tentar de novo' }))
    await expect(args.onMore).toHaveBeenCalledOnce()
  },
}
