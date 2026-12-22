import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { MENU_ROW } from './button-class'
import { Menu, MenuLink, Popover } from './popover'
import { LoadedPopover } from './popover-parts'

// The popovers of the web (#2745): a menu of links (Explorar's chips) and a panel of anything (the ⋯ of a row, the
// Cartaz's "?"), on shadcn's DropdownMenu and Popover.

const CHIP =
  'group inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-sm border-(length:--border-width-stroke) border-line-strong bg-raised px-3 text-control-s text-fg'

export default {
  title: 'Design system/Popover',
  component: Popover,
  parameters: { axe: true, tapTargets: true },
} satisfies Meta<typeof Popover>

export const ChipMenu: StoryObj = {
  render: () => (
    <Menu title="Década" triggerClassName={CHIP} trigger="Década">
      <MenuLink href="/explorar?decada=2010" current>
        anos 2010
      </MenuLink>
      <MenuLink href="/explorar?decada=2000">anos 2000</MenuLink>
    </Menu>
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body)
    const chip = within(canvasElement).getByRole('button', { name: 'Década' })
    await userEvent.click(chip)
    const menu = await body.findByRole('menu', { name: 'Década' })
    await expect(within(menu).getAllByRole('menuitem')).toHaveLength(2)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull())
  },
}

export const RowPanel: StoryObj = {
  render: () => (
    <div className="flex justify-end">
      <LoadedPopover
        kind="popover"
        label="Mais sobre O Farol"
        title="Mais sobre O Farol"
        align="end"
        startOpen
        triggerClassName="inline-flex size-11 items-center justify-center rounded-full text-fg-2"
        trigger="⋯"
        popupClassName="w-max max-w-72 p-1"
      >
        <a className={MENU_ROW} href="/filme/1">
          Ver o filme
        </a>
        <button type="button" className={MENU_ROW}>
          Tirar da lista
        </button>
      </LoadedPopover>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body)
    await expect(
      await body.findByRole('dialog', { name: 'Mais sobre O Farol' }),
    ).toBeVisible()
  },
}
