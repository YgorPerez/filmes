// The ⋯ of a list's row (#1368): closed, then open with its rows.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { MENU_ROW } from '../ds/menu-row'
import { RowMenu } from './row-menu'

const meta = {
  component: RowMenu,
  args: {
    label: 'Mais sobre O Farol de Areia',
    children: (
      <>
        <a href="#editar" className={MENU_ROW}>
          Editar
        </a>
        <a href="#curtidas" className={MENU_ROW}>
          Curtidas e comentários
        </a>
      </>
    ),
  },
  decorators: [
    (Story) => (
      <div className="flex justify-end p-4 pb-40">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RowMenu>

export default meta

type Story = StoryObj<typeof meta>

export const Closed: Story = {}

/** The ⋯ opens its rows. */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByLabelText('Mais sobre O Farol de Areia'))
    await expect(canvas.getByRole('link', { name: 'Editar' })).toBeVisible()
  },
}
