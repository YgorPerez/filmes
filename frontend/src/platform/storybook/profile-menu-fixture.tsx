import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { composeStory } from '@storybook/react-vite'
import { screen } from 'storybook/test'
import { vi } from 'vite-plus/test'
import { ProfileMenu } from '../../ui/ds/profile-menu'
import type { MenuRead } from '../../ui/ds/profile-menu-props'

export async function firstDialog() {
  // Start the DOM lookup only once both lazy imports have settled.
  await Promise.all([
    import('../../ui/ds/overlay-parts'),
    import('../../ui/ds/profile-menu-panel'),
  ])
  return screen.findByRole('dialog')
}

export async function renderMenu() {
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
