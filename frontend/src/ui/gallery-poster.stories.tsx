// A poster of the Galeria (#562): idle, with its 1–10 strip open, rated
// (with Desfazer), and seen without a Nota.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GalleryPoster, SeenSheet } from './gallery-poster'
import { GALLERY_PAGE } from './gallery.fixture'

const film = GALLERY_PAGE.films[0]!

const meta = {
  component: GalleryPoster,
  args: { film, n: 1, mark: null, onSeen: fn() },
  decorators: [
    (Story) => (
      <ul aria-label="Filmes" className="w-[160px] p-lg">
        <Story />
      </ul>
    ),
  ],
} satisfies Meta<typeof GalleryPoster>

export default meta

type Story = StoryObj<typeof meta>

/** Not seen: the tape, "Já vi" and the "…" menu. */
export const Idle: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.click(
      page.getByRole('button', { name: 'Já vi Pequenos Milagres' }),
    )
    await expect(args.onSeen).toHaveBeenCalled()
    await userEvent.click(page.getByText('Mais ações'))
    await expect(
      page.getByRole('link', { name: 'Abrir a página do filme' }),
    ).toHaveAttribute('href', '/filme/tt9000601')
  },
}

/** Its strip open at the foot of the screen. */
export const StripOpen: Story = {
  args: { open: true },
  render: (args) => (
    <>
      <GalleryPoster {...args} />
      <SeenSheet
        film={args.film}
        mark={null}
        refused={null}
        onSay={fn()}
        onClose={fn()}
      />
    </>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('group', { name: 'Nota de Pequenos Milagres' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Já vi, mas reveria' }),
    ).toBeVisible()
  },
}

/** Just rated 8: the stamp, and Desfazer. */
export const Rated: Story = {
  args: { mark: 8, onUndo: fn() },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    // The sticker comes in from transparent (`animate-stick`).
    await expect(page.getByText('Já vi · 8')).toBeInTheDocument()
    await expect(page.getByRole('button', { name: 'Desfazer' })).toBeVisible()
  },
}

/** Seen without a Nota. */
export const SeenWithoutNota: Story = {
  args: { mark: 'seen' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Já vi', { selector: 'span' }),
    ).toBeInTheDocument()
  },
}
