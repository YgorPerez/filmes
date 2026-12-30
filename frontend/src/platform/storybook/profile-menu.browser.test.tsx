import { screen, within } from 'storybook/test'
import { expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser/context'
import { facesKey } from '../../ui/ds/profile-menu-props'
import { firstDialog, renderMenu } from './profile-menu-fixture'

// Keep this case in its own browser file. Once a popover has opened, later
// triggers skip the lazy first press that starts the read.
// Hold the real panel until the first reply is cached, even on a warm Vite server.
const panel = vi.hoisted(() => Promise.withResolvers<void>())
vi.mock(import('../../ui/ds/profile-menu-panel'), async (original) => {
  await panel.promise
  return original()
})

it('reads faces on activation, once per opening even when the first reply beats the menu', async () => {
  const { client, load, pending } = await renderMenu()
  const trigger = screen.getByRole('button')
  trigger.focus()
  expect(load).not.toHaveBeenCalled()
  trigger.click()
  expect(load).toHaveBeenCalledTimes(1)
  await expect.poll(() => client.getQueryData(facesKey())).toBeDefined()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('dialog')).toBeNull()
  panel.resolve()
  const menu = await firstDialog()
  await within(menu).findByRole('button', { name: /^Ana/ })
  expect(load).toHaveBeenCalledTimes(1)
  await userEvent.keyboard('{Escape}')
  await expect.poll(() => screen.queryByRole('dialog')).toBeNull()
  await expect
    .poll(() => document.activeElement)
    .toBe(screen.getByRole('button'))
  await userEvent.keyboard('{Enter}')
  await screen.findByRole('dialog')
  await expect.poll(() => load).toHaveBeenCalledTimes(2)
  await userEvent.keyboard('{Escape}')
  await expect.poll(() => screen.queryByRole('dialog')).toBeNull()
  await userEvent.keyboard('{Enter}')
  const reopened = await screen.findByRole('dialog')
  pending.resolve({
    households: [
      { id: '1', name: 'Casa', faces: [{ person: '1', name: 'Updated' }] },
    ],
  })
  await within(reopened).findByRole('button', { name: /^Updated/ })
  expect(load).toHaveBeenCalledTimes(2)
  await userEvent.keyboard('{Escape}')
})
