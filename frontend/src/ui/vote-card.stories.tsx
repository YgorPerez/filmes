// The swipe's card (#420): the whole poster, and over its bottom the
// title, the facts and the arrow to the full sheet.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createRef } from 'react'
import { expect, within } from 'storybook/test'
import { VoteCard } from './vote-card'
import { VOTES } from './session-votes.copy'
import { GUEST_FILMS as FILMS } from './session-votes.fixture'

const [first, second] = FILMS
if (!first || !second) throw new Error('Expected the deck’s films')

const top = {
  heading: createRef<HTMLHeadingElement>(),
  open: () => undefined,
  stamp: null,
  near: 0,
  handlers: {
    onPointerDown: () => undefined,
    onPointerMove: () => undefined,
    onPointerUp: () => undefined,
    onPointerCancel: () => undefined,
  },
  style: {},
}

const meta = {
  component: VoteCard,
  args: { film: first, viewer: 'iara', top },
  // The deck's stage: the card fits its height and width.
  decorators: [
    (Story) => (
      <div
        data-theme="dark"
        className="grid h-[600px] place-items-center bg-raised p-sm [container-type:size]"
      >
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof VoteCard>

export default meta

type Story = StoryObj<typeof meta>

export const Poster: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: first.title }),
    ).toBeVisible()
    await expect(canvas.getByRole('button', { name: VOTES.more })).toBeVisible()
    // The ClassInd badge with the year and the runtime (#573).
    await expect(
      canvas.getByRole('img', { name: 'Classificação indicativa: 14 anos' }),
    ).toBeVisible()
  },
}

/** Dragged near the sim line: the SIM sticker on the poster. */
export const Stamped: Story = {
  args: { top: { ...top, stamp: 'yes', near: 1 } },
}

/** Without a poster, the title on the cover; a film for everyone. */
export const WithoutPoster: Story = {
  args: {
    film: { ...second, card: second.card && { ...second.card, poster: null } },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('img', { name: 'Livre' }),
    ).toBeVisible()
  },
}

/** A film that came in after her last Voto, with a long title. */
export const NewAndLong: Story = {
  args: {
    film: {
      ...second,
      new: true,
      title: 'Jogos, Trapaças e Dois Canos Fumegantes',
      card: second.card && {
        ...second.card,
        originalTitle: 'Lock, Stock and Two Smoking Barrels',
      },
    },
  },
}

/** The card behind, without a poster: its title on the cover wraps at
 * word breaks, never cut at the card's edge ("Os Bons Co…", #1105). */
export const BehindWithoutPoster: Story = {
  args: {
    film: {
      ...second,
      title: 'Os Bons Companheiros e os Extraordinariamente Desaparecidos',
      card: second.card && { ...second.card, poster: null },
    },
    top: undefined,
    behind: { progress: 0 },
  },
  // A small phone's deck.
  decorators: [
    (Story) => (
      <div className="grid h-[420px] w-[280px] place-items-center [container-type:size]">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const card = canvasElement.querySelector('article')
    const cover = card?.querySelector(':scope > span')
    if (!card || !(cover instanceof HTMLElement)) throw new Error('no cover')
    const edge = card.getBoundingClientRect()
    const words = cover.getBoundingClientRect()
    await expect(words.left).toBeGreaterThanOrEqual(edge.left)
    await expect(words.right).toBeLessThanOrEqual(edge.right)
    await expect(cover.scrollWidth).toBeLessThanOrEqual(cover.clientWidth)
  },
}

/** The card behind the top one, waiting smaller, its words out of sight
 * until it comes up (#1298). */
export const Behind: Story = {
  args: { film: second, top: undefined, behind: { progress: 0 } },
  play: async ({ canvasElement }) => {
    const words = canvasElement.querySelector('article > div[style]')
    await expect(words).toHaveTextContent(second.title)
    await expect(words).toHaveStyle({ opacity: '0' })
  },
}
