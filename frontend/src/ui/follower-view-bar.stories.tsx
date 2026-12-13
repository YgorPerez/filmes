// "Como os outros me veem" (#1683): the bar over her Perfil in the
// follower's view, open, closed and Oculto, each with the way back.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FollowerViewBar } from './follower-view-bar'

const meta = {
  title: 'Perfil/Como os outros me veem',
  component: FollowerViewBar,
  args: { state: 'open', back: '/u/ana' },
} satisfies Meta<typeof FollowerViewBar>
export default meta

type Story = StoryObj<typeof meta>

/** Her open Perfil: this is what a follower sees. */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Assim quem te segue vê seu Perfil.',
    )
    await expect(
      canvas.getByRole('link', { name: 'Voltar ao meu Perfil' }),
    ).toHaveAttribute('href', '/u/ana')
  },
}

/** Her closed Perfil: nobody else sees it. */
export const Closed: Story = {
  args: { state: 'closed' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /fechado: ninguém além de você/,
    )
  },
}

/** Her Perfil hidden by an admin: nobody else sees it either. */
export const Hidden: Story = {
  args: { state: 'hidden' },
}
