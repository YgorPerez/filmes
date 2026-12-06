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
    await expect(canvas.getByRole('img', { name: 'Netflix' })).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: /ver onde assistir/ }),
    ).toBeVisible()
    await expect(canvas.getByText(WATCH.attribution)).toBeVisible()
  },
}

export const ByName: Story = { args: { providers: OFFERS } }

export const NoOffer: Story = {
  args: { providers: NO_OFFER },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(WATCH.none)).toBeVisible()
  },
}

export const SourceOff: Story = {
  args: { providers: undefined },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}
