// "Onde assistir" (#482): offers of several kinds, by logo or by name;
// none in Brazil; and the source off, which shows nothing.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { WatchProvidersBlock } from './watch-providers'
import { WATCH } from './watch-providers.copy'
import { NO_OFFER, OFFERS, WITH_LOGOS } from './watch-providers.fixture'

const meta = {
  component: WatchProvidersBlock,
  args: { providers: WITH_LOGOS },
} satisfies Meta<typeof WatchProvidersBlock>

export default meta

type Story = StoryObj<typeof meta>

export const Offers: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const logo = canvas.getByRole('img', { name: 'Netflix' })
    await expect(logo).toBeVisible()
    await expect(logo).toHaveAttribute('src', WITH_LOGOS.flatrate[0]?.logo)
    const link = canvas.getByRole('link', { name: /ver onde assistir/ })
    await expect(link).toHaveAttribute('href', WITH_LOGOS.link)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link.getAttribute('rel')).toContain('noopener')
    await expect(canvas.getByText(WATCH.attribution)).toBeVisible()
  },
}

/** By kind, free and with ads together, each service named; no empty kind. */
export const ByName: Story = {
  args: { providers: OFFERS },
  play: async ({ canvasElement }) => {
    const block = within(
      within(canvasElement).getByRole('region', { name: WATCH.title }),
    )
    const group = (kind: string) =>
      within(block.getByRole('list', { name: kind }))
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    await expect(group('assinatura')).toEqual(['Netflix', 'Claro video'])
    await expect(group('grátis ou com anúncios')).toEqual([
      'Pluto TV',
      'YouTube Free',
    ])
    await expect(group('aluguel')).toEqual(['Apple TV'])
    await expect(block.queryByRole('list', { name: 'compra' })).toBeNull()
    await expect(block.getByText('dados: JustWatch')).toBeVisible()
  },
}

export const NoOffer: Story = {
  args: { providers: NO_OFFER },
  play: async ({ canvasElement }) => {
    const block = within(
      within(canvasElement).getByRole('region', { name: WATCH.title }),
    )
    await expect(block.getByText(WATCH.none)).toBeVisible()
    await expect(block.queryByRole('link')).toBeNull()
    await expect(block.queryByRole('list')).toBeNull()
  },
}

export const SourceOff: Story = {
  args: { providers: undefined },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}
