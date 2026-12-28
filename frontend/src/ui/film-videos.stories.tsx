import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { expect, waitFor } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FilmVideos } from './film-videos'
import { withVideos } from './screens/similar.fixture'

// "Vídeos" on a title's page (#4520): the trailer first and largest, each video by its still. The stories never tap a
// card: the player is YouTube's.

const page = {
  id: 'tt9000101',
  title: 'O Farol de Areia',
  trailer: 'https://www.youtube.com/watch?v=storyTrailer',
  otherVideos: true,
} as const

const meta = {
  title: 'Title page/Vídeos',
  component: FilmVideos,
  // The page's column, which the cards measure.
  decorators: [
    (Story) => (
      <div className="@container max-w-[640px]">
        <Story />
      </div>
    ),
    (Story) => {
      const [client] = useState(
        () =>
          new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      )
      return (
        <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>
      )
    },
    dark,
  ],
  parameters: { axe: true, tapTargets: true },
} satisfies Meta<typeof FilmVideos>
export default meta
type Story = StoryObj<typeof meta>

/** 356px at least where the column has them, and no wider than it. The second
 * still does not load, and its card keeps the name and the type. */
export const Fileira: Story = {
  args: { page },
  decorators: [withVideos(page.id)],
  play: async ({ canvas, canvasElement }) => {
    const card = (name: string) => canvas.findByRole('button', { name })
    const trailer = await card('O Farol de Areia Trailer')
    const teaser = await card('O Farol de Areia | Teaser Teaser')
    const broken = await card('Marina Duarte apresenta a ilha Especial')
    const column = canvasElement.querySelector('section')!.offsetWidth
    await expect(teaser.offsetWidth).toBe(Math.min(356, column))
    await expect(trailer.offsetWidth).toBe(Math.min(400, column))
    await waitFor(() => expect(trailer.querySelector('img')).not.toBeNull())
    broken.scrollIntoView({ inline: 'center' })
    await waitFor(() => expect(broken.querySelector('img')).toBeNull())
    // No word is cut by the card's foot.
    for (const one of canvas.getAllByRole('button', { name: /Farol|ilha/ }))
      await expect(one.scrollHeight).toBeLessThanOrEqual(one.clientHeight)
  },
}

/** A title whose only video is the trailer. */
export const SoTrailer: Story = {
  args: { page: { id: 'tt9000102', title: page.title, trailer: page.trailer } },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('listitem')).toHaveLength(1)
  },
}

/** The trailer comes with the page, and is there though the others failed:
 * no server answers a story. */
export const OutrosFalharam: Story = {
  args: { page: { ...page, id: 'tt9000103' } },
  play: async ({ canvas, canvasElement }) => {
    const words = await canvas.findByRole('alert')
    await expect(words).toHaveTextContent(
      'Não deu para carregar os outros vídeos.',
    )
    // Beside the trailer where the column has the room.
    const { right } = canvasElement
      .querySelector('section')!
      .getBoundingClientRect()
    if (innerWidth >= 1280)
      await expect(words.getBoundingClientRect().right).toBeLessThanOrEqual(
        right,
      )
    await expect(
      canvas.getByRole('button', { name: 'O Farol de Areia Trailer' }),
    ).toBeVisible()
  },
}
