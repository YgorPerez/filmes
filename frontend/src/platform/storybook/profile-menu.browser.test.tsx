import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { composeStory } from '@storybook/react-vite'
import { screen, within } from 'storybook/test'
import { expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser/context'
import { ProfileMenu } from '../../ui/ds/profile-menu'
import type { MenuRead } from '../../ui/ds/profile-menu-props'

it('reads faces on activation, once per opening even when the first reply beats the menu', async () => {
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
  const trigger = screen.getByRole('button')
  trigger.focus()
  expect(load).not.toHaveBeenCalled()
  trigger.click()
  expect(load).toHaveBeenCalledTimes(1)
  const menu = await screen.findByRole('dialog')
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
