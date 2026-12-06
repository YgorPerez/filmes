// The trailer in place (#636): idle, with nothing of YouTube loaded;
// playing, after the tap; closed, the focus back on the button; and a
// link only, as in the MCP Apps view.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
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
  },
}

/** Esc takes the player out and the focus goes back to the button. */
export const Closed: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(playButton(canvasElement))
    await userEvent.keyboard('{Escape}')
    await expect(canvasElement.querySelector('iframe')).toBeNull()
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
