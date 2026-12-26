// @vitest-environment happy-dom
// Signing out empties what Query holds (#3487): nothing personal stays for whoever uses the computer next.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { TERMS } from '#/content/terms'
import { ConsentStep } from './consent-step'
import { YouLanding } from './you-landing'

const left = vi.fn<(event: Event) => void>((event) => event.preventDefault())
afterEach(() => {
  cleanup()
  window.removeEventListener('submit', left)
  left.mockClear()
})

test.each([
  [
    'Você',
    () => (
      <YouLanding
        avatar={undefined}
        toWatch={null}
        profile
        name="Ana"
        email="ana@example.test"
        handle="ana"
        stats="/pessoas/ana/estatisticas"
        menu={{
          viewers: [{ person: 'ana', name: 'Ana' }],
          households: [],
          createHref: '/casas/nova',
          change: async () => ({ error: 'falha' }),
        }}
      />
    ),
  ],
  [
    'the sign-up step',
    () => (
      <ConsentStep
        step={{ name: 'Ana', missing: ['terms'], terms: TERMS.version }}
        refused={false}
      />
    ),
  ],
])('Sair of %s leaves nothing in Query', async (_, component) => {
  window.addEventListener('submit', left)
  const client = new QueryClient()
  client.setQueryData(['owner'], { person: 'ana' })
  client.setQueryData(['owner', 'ana', 'shelves'], { shelves: [] })
  const router = createRouter({
    routeTree: createRootRoute({ component }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Sair' }))
  expect(left).toHaveBeenCalledTimes(1)
  expect(client.getQueryCache().getAll()).toEqual([])
})
