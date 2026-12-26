import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { OutsideReviews, type LoadOutsideReviews } from './outside-reviews'
import {
  ARABIC_REVIEW,
  LONG_REVIEW,
  OUTSIDE,
  SPOILER_REVIEW,
} from './outside-reviews.fixture'

// The reviews from Trakt on a title's page (#3833): closed, several, a long
// one, a spoiler, none, slow and failed.

const meta = {
  title: 'Title page/Resenhas do Trakt',
  component: OutsideReviews,
  decorators: [dark],
  args: { id: 'tt9000101', load: async () => OUTSIDE },
} satisfies Meta<typeof OutsideReviews>
export default meta
type Story = StoryObj<typeof OutsideReviews>
type Play = Parameters<NonNullable<Story['play']>>[0]

const open = async ({ canvas, userEvent }: Play) =>
  userEvent.click(canvas.getByText('Resenhas do Trakt'))

const asked = fn<LoadOutsideReviews>(async () => OUTSIDE)

/** Nothing is asked until she opens it, and then once. */
export const Closed: Story = {
  args: { load: asked },
  play: async (play) => {
    asked.mockClear()
    await expect(asked).not.toHaveBeenCalled()
    await open(play)
    await play.canvas.findByText('Sample Long')
    await open(play)
    await open(play)
    await expect(asked).toHaveBeenCalledTimes(1)
    await open(play)
  },
}

export const Several: Story = {
  play: async (play) => {
    const { canvas } = play
    await open(play)
    await expect(
      await canvas.findByText('Um filme lento, e cada minuto vale a pena.'),
    ).toHaveProperty('parentElement.lang', 'pt')
    await expect(
      canvas.getByRole('link', { name: 'Abrir no Trakt: Sample Long' }),
    ).toHaveAttribute('href', 'https://trakt.tv/comments/1')
  },
}

/** Its start, then the text, then the spoiler in it. */
export const Long: Story = {
  args: { load: async () => [LONG_REVIEW] },
  play: async (play) => {
    const { canvas, canvasElement, userEvent } = play
    await open(play)
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Ler mais: Sample Long' }),
    )
    await expect(
      canvas.getByRole('link', { name: 'the island’s page' }),
    ).toHaveAttribute('rel', 'noopener noreferrer nofollow ugc')
    await expect(canvasElement.innerHTML).not.toContain('never there')
    await userEvent.click(
      canvas.getByRole('button', {
        name: 'Mostrar spoilers do texto: Sample Long',
      }),
    )
    const text = canvas.getByText(/The keeper was never there/)
    await expect(text.closest('[lang]')).toHaveFocus()
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

/** Not in the page until she asks. */
export const Spoiler: Story = {
  args: { load: async () => [SPOILER_REVIEW] },
  play: async (play) => {
    const { canvas, canvasElement, userEvent } = play
    await open(play)
    const show = await canvas.findByRole('button', {
      name: 'Mostrar spoiler: sample_twist',
    })
    await expect(canvasElement.innerHTML).not.toContain('Nobody lives')
    await userEvent.click(show)
    await expect(canvas.getByText(/Nobody lives/)).toBeVisible()
  },
}

export const RightToLeft: Story = {
  args: { load: async () => [ARABIC_REVIEW, LONG_REVIEW] },
  play: async (play) => {
    const { canvas } = play
    await open(play)
    const side = async (words: RegExp) =>
      getComputedStyle(await canvas.findByText(words)).direction
    await expect(await side(/^Sand Lighthouse/)).toBe('rtl')
    await expect(await side(/^The lighthouse/)).toBe('ltr')
  },
}

export const None: Story = {
  args: { load: async () => [] },
  play: async (play) => {
    await open(play)
    await play.canvas.findByText('Ninguém escreveu sobre este título no Trakt.')
  },
}

export const Slow: Story = {
  args: { load: () => new Promise(() => undefined) },
  play: open,
}

const failsOnce = fn<LoadOutsideReviews>(async () => OUTSIDE)

/** Closing and opening asks again. */
export const Failed: Story = {
  args: { load: failsOnce },
  play: async (play) => {
    // Storybook clears the mocks before each story.
    failsOnce.mockResolvedValueOnce(null)
    await open(play)
    await play.canvas.findByText('As resenhas do Trakt não abriram.')
    await open(play)
    await open(play)
    await play.canvas.findByText('Sample Long')
  },
}
