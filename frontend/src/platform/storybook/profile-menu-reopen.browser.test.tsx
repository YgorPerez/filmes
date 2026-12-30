import { screen, within } from 'storybook/test'
import { expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser/context'
import { firstDialog, renderMenu } from './profile-menu-fixture'

it('reopening during exit keeps the pending refresh and displays its reply once', async () => {
  const { load, pending } = await renderMenu()
  screen.getByRole('button').click()
  const first = await firstDialog()
  await within(first).findByRole('button', { name: /^Ana/ })
  await userEvent.keyboard('{Escape}')
  await expect.poll(() => first.isConnected).toBe(false)
  const trigger = screen.getByRole('button')
  trigger.click()
  const menu = await screen.findByRole('dialog')
  await expect.poll(() => load).toHaveBeenCalledTimes(2)
  await expect.poll(() => getComputedStyle(menu).opacity).toBe('1')
  // Reopen on the browser's first exit frame, before the portal unmounts.
  const reopened = Promise.withResolvers<string>()
  menu.addEventListener(
    'transitionstart',
    (event) => {
      if (event.target !== menu || event.propertyName !== 'opacity') return
      const duration = getComputedStyle(menu).transitionDuration
      trigger.click()
      reopened.resolve(duration)
    },
    { once: true },
  )
  await userEvent.keyboard('{Escape}')
  expect(await reopened.promise).toBe('0.12s')
  await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('true')
  pending.resolve({
    households: [
      { id: '1', name: 'Casa', faces: [{ person: '1', name: 'Updated' }] },
    ],
  })
  const current = await screen.findByRole('dialog')
  await within(current).findByRole('button', { name: /^Updated/ })
  expect(within(current).queryByRole('button', { name: /^Ana/ })).toBeNull()
  expect(load).toHaveBeenCalledTimes(2)
  await userEvent.keyboard('{Escape}')
})
