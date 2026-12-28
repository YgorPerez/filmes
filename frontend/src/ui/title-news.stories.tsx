import type { NewsHeadline } from '@filmes/finder/news-headlines'
import { TITLE_NEWS } from '@filmes/finder/news-headlines'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { TitleNews } from './title-news'
import { NEWS } from './title-news.fixture'
import { newsQuery } from './title-news-query'

// Notícias on a film's page (#3850, #4537): the rail of the Guardian's articles, read already. When it asks, and that
// it goes away with nothing to show, is in `title-news.test.tsx`; its place on the page, in `Screens/Filme`.

const FILM = 'tt9000101'

const withNews = (news: readonly NewsHeadline[]) =>
  function News(Story: () => ReactNode) {
    const [client] = useState(() => {
      const next = new QueryClient()
      next.setQueryData(newsQuery(FILM).queryKey, news)
      return next
    })
    return (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    )
  }

const meta = {
  title: 'Title page/Notícias',
  component: TitleNews,
  args: { id: FILM },
  decorators: [withNews(NEWS)],
  parameters: { axe: true, tapTargets: true },
} satisfies Meta<typeof TitleNews>
export default meta
type Story = StoryObj<typeof meta>

/** Every article whole, the one without a photo too, under the warning. */
export const Fileira: Story = {
  play: async ({ canvas }) => {
    const rail = await canvas.findByRole('list', { name: TITLE_NEWS.title })
    const cards = within(rail).getAllByRole('link')
    await expect(cards.map((card) => card.getAttribute('href'))).toEqual(
      NEWS.map(({ url }) => url),
    )
    for (const [i, card] of cards.entries()) {
      const headline = within(card).getByText(NEWS[i]!.headline)
      await expect(headline).toHaveAttribute('lang', 'en')
      await expect(card.scrollHeight).toBeLessThanOrEqual(card.clientHeight)
    }
    await waitFor(() =>
      expect(cards.map((card) => !!card.querySelector('img'))).toEqual(
        NEWS.map(({ photo }) => !!photo),
      ),
    )
    // A credit may be in the photo.
    await expect(
      getComputedStyle(cards[0]!.querySelector('img')!).objectFit,
    ).toBe('contain')
    const warning = canvas.getByText(new RegExp(TITLE_NEWS.warning))
    await expect(
      warning.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    await expect(
      canvas.getByRole('img', { name: 'Powered by The Guardian' }),
    ).toBeVisible()
  },
}

export const Escuro: Story = { decorators: [dark], play: Fileira.play }

/** The photos do not load. */
export const SemFotos: Story = {
  decorators: [withNews(NEWS.map((one) => ({ ...one, photo: 'data:,' })))],
  play: async ({ canvas }) => {
    const rail = await canvas.findByRole('list', { name: TITLE_NEWS.title })
    await waitFor(() => expect(rail.querySelector('img')).toBeNull())
    for (const card of within(rail).getAllByRole('link'))
      await expect(card.scrollHeight).toBeLessThanOrEqual(card.clientHeight)
  },
}
