import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { LoadMore } from './load-more'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Load more',
  component: LoadMore,
  args: {
    loading: false,
    failed: false,
    onMore: fn(),
    words: {
      more: 'Mais filmes',
      loading: 'Carregando mais filmes',
      failed: 'Não deu para trazer mais filmes.',
      retry: 'Tentar de novo',
    },
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof LoadMore>

export default meta

type Story = StoryObj<typeof meta>

export const Ready: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Mais filmes' }),
    )
    await expect(args.onMore).toHaveBeenCalledOnce()
  },
}

/** The next page on its way: the cards' skeletons where it will land. */
export const Loading: Story = {
  args: { loading: true },
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status')).toHaveTextContent(
      'Carregando mais filmes',
    )
    await userEvent.click(page.getByRole('button', { name: 'Mais filmes' }))
    await expect(args.onMore).not.toHaveBeenCalled()
  },
}

export const Failed: Story = {
  args: { failed: true },
  decorators: [dark],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status')).toHaveTextContent(
      'Não deu para trazer mais filmes.',
    )
    await expect(
      page.getByRole('button', { name: 'Tentar de novo' }),
    ).toBeVisible()
  },
}
