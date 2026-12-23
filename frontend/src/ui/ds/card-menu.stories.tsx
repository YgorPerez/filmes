import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { CardMenu } from './card-menu'
import { dark } from './theme-decorators'

export default {
  title: 'Design system/Card menu',
  component: CardMenu,
  parameters: { axe: true, tapTargets: true },
  // The card it stands over.
  decorators: [
    (Story) => (
      <div className="relative m-4 h-64 w-36">
        <Story />
      </div>
    ),
    dark,
  ],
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
    const body = within(canvasElement.ownerDocument.body)
    const dialog = await body.findByRole('dialog', { name: 'Cais' })
    await expect(
      within(dialog)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Assistir', 'Ver detalhes'])
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull())
    // The first press swaps the plain button for Base UI's trigger, which
    // takes the focus back when the panel closes.
    await waitFor(() =>
      expect(
        within(canvasElement).getByRole('button', { name: 'Opções: Cais' }),
      ).toHaveFocus(),
    )
  },
}
