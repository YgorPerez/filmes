import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { CardMenu } from './card-menu'
import { dark } from './theme-decorators'

export default {
  title: 'Design system/Card menu',
  component: CardMenu,
  parameters: { axe: true, tapTargets: true },
  decorators: [dark],
} satisfies Meta<typeof CardMenu>

export const Options: StoryObj<typeof CardMenu> = {
  args: {
    film: { id: '1', title: 'Cais' },
    href: '/filme/1',
    row: 'para-voce',
    playHref: '/filme/1?continuar=sim',
  },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: 'Opções: Cais',
    })
    await userEvent.click(button)
    const dialog = await within(canvasElement.ownerDocument.body).findByRole(
      'dialog',
    )
    await expect(within(dialog).getAllByRole('link')).toHaveLength(2)
    await userEvent.keyboard('{Escape}')
  },
}
