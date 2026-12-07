import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { LoadMore } from './load-more'
import { dark, light } from './theme-frame'

const words = {
  more: 'Mais pessoas',
  loading: 'Carregando mais pessoas…',
  failed: 'Não deu para trazer mais pessoas.',
  retry: 'Tentar de novo',
}

const meta = {
  title: 'Design system/Load more',
  component: LoadMore,
  args: {
    words,
    more: { more: fn(), loading: false, failed: false },
    onMore: fn(),
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof LoadMore>

export default meta

type Story = StoryObj<typeof meta>

export const Ready: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Mais pessoas' }),
    )
    await expect(args.onMore).toHaveBeenCalled()
  },
}

/** While the page comes: the skeleton lines, and the button waits. */
export const Loading: Story = {
  args: { more: { more: fn(), loading: true, failed: false } },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button')
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(button)
    await expect(args.onMore).not.toHaveBeenCalled()
  },
}

export const Failed: Story = {
  args: { more: { more: fn(), loading: false, failed: true } },
}

export const Dark: Story = { decorators: [dark] }
