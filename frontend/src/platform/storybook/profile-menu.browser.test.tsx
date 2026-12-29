import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { composeStory } from '@storybook/react-vite'
import { screen, within } from 'storybook/test'
import { expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser/context'
import { ProfileMenu } from '../../ui/ds/profile-menu'
import { facesKey, type MenuRead } from '../../ui/ds/profile-menu-props'

// Hold the real panel until the first reply is cached, even on a warm Vite server.
const panel = vi.hoisted(() => Promise.withResolvers<void>())
vi.mock(import('../../ui/ds/profile-menu-panel'), async (original) => {
  await panel.promise
  return original()
})

async function firstDialog() {
  panel.resolve()
  // Start the DOM lookup only once both lazy imports have settled.
  await Promise.all([
    import('../../ui/ds/overlay-parts'),
    import('../../ui/ds/profile-menu-panel'),
  ])
  return screen.findByRole('dialog')
}

async function renderMenu() {
  const client = new QueryClient()
  const viewers = [{ person: '1', name: 'Ana' }]
  const pending = Promise.withResolvers<MenuRead>()
  const load = vi
    .fn<() => Promise<MenuRead>>()
    .mockResolvedValueOnce({
      households: [{ id: '1', name: 'Casa', faces: viewers }],
    })
    .mockReturnValue(pending.promise)
  const story = composeStory(
    {
      render: () => (
        <QueryClientProvider client={client}>
          <ProfileMenu
            viewers={viewers}
            households={[]}
            load={load}
            change={async () => ({ error: 'falha' })}
          />
        </QueryClientProvider>
      ),
    },
    { title: 'Profile menu activation' },
  )
  await story.run()
  return { client, load, pending }
}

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
