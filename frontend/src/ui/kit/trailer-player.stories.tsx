// The trailer in place (#636): idle, with nothing of YouTube loaded;
// playing, after the tap; closed, the focus back on the button; and a
// link only, as in the MCP Apps view.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { TrailerPlayer } from './trailer-player'

const meta = {
  component: TrailerPlayer,
  args: {
    trailer: 'https://www.youtube.com/watch?v=hOrAsPtBr01',
    title: 'As Horas Lentas',
  },
  decorators: [
    (Story) => (
      <div className="max-w-[560px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TrailerPlayer>

export default meta

type Story = StoryObj<typeof meta>

const playButton = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole('button', {
    name: 'Ver o trailer de As Horas Lentas',
  })

/** Before the tap: the button and the link, no frame. */
export const Idle: Story = {
  play: async ({ canvasElement }) => {
    await expect(playButton(canvasElement)).toBeVisible()
    await expect(
      within(canvasElement).getByRole('link', { name: 'Abrir no YouTube' }),
    ).toHaveAttribute('href', 'https://www.youtube.com/watch?v=hOrAsPtBr01')
    await expect(canvasElement.querySelector('iframe')).toBeNull()
  },
}

/** After the tap: YouTube's player from the nocookie host, playing. */
export const Playing: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(playButton(canvasElement))
    const frame = within(canvasElement).getByTitle('Trailer de As Horas Lentas')
    await expect(frame).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/hOrAsPtBr01?autoplay=1',
    )
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Fechar o trailer de As Horas Lentas',
      }),
    ).toHaveFocus()
    // Another key leaves it playing.
    await userEvent.keyboard('a')
    await expect(canvasElement.querySelector('iframe')).not.toBeNull()
  },
}

/** Its own button takes the player out, the focus back on Ver o trailer. */
export const ClosedByButton: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(playButton(canvasElement))
    await userEvent.click(
      within(canvasElement).getByRole('button', {
        name: 'Fechar o trailer de As Horas Lentas',
      }),
    )
    await expect(canvasElement.querySelector('iframe')).toBeNull()
    await expect(playButton(canvasElement)).toHaveFocus()
  },
}

/**
 * Esc takes the player out and the focus goes back to the button; the
 * key stops there, so it never closes the sheet around the trailer.
 */
export const Closed: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(playButton(canvasElement))
    const close = within(canvasElement).getByRole('button', {
      name: /Fechar o trailer/u,
    })
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    close.dispatchEvent(escape)
    await expect(escape.defaultPrevented).toBe(true)
    await waitFor(() =>
      expect(canvasElement.querySelector('iframe')).toBeNull(),
    )
    await expect(playButton(canvasElement)).toHaveFocus()
  },
}

/** In the MCP Apps view, which loads no frame: the link only. */
export const LinkOnly: Story = {
  args: { inPlace: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button')).toBeNull()
    await expect(
      within(canvasElement).getByRole('link', { name: 'Abrir no YouTube' }),
    ).toBeVisible()
  },
}

/** An address that is no YouTube video stays a link. */
export const NotAVideo: Story = {
  args: { trailer: 'https://vimeo.com/123', title: 'Sal & Ferrugem' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button')).toBeNull()
    await expect(
      within(canvasElement).getByRole('link', { name: 'Abrir no YouTube' }),
    ).toHaveAttribute('href', 'https://vimeo.com/123')
  },
}

const ADDRESSES = [
  'https://youtube.com/watch?v=a-b_c',
  'https://www.youtube.com/watch',
  'https://www.youtube.com/watch?v=x"y',
  'https://evil.example/watch?v=abc',
  'not a url',
]

/** Only a YouTube watch link with a clean id plays in place. */
export const Addresses: Story = {
  render: () => (
    <>
      {ADDRESSES.map((link) => (
        <TrailerPlayer key={link} trailer={link} title={link} />
      ))}
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getAllByRole('button').map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Ver o trailer de https://youtube.com/watch?v=a-b_c'])
    await expect(canvas.getAllByRole('link')).toHaveLength(5)
  },
}
