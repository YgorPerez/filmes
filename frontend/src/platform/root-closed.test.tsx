// With nobody's profile open the root itself is refused (#3678): what arrives
// is still a whole page, with its CSS and its scripts, and nothing of hers.
import {
  createMemoryHistory,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToReadableStream } from 'react-dom/server.edge'
import { expect, it, vi } from 'vite-plus/test'
import { Route as Root } from '#/routes/__root'

vi.mock('#/content/owner', async (original) => ({
  ...(await original<object>()),
  ownerQuery: {
    queryKey: ['owner'],
    queryFn: async () => {
      throw new Error('choose_profile')
    },
  },
}))
vi.mock('#/content/site-origin', () => ({
  siteOrigin: async () => 'https://finder.example',
}))
// Only the server function: what the page does with its answer is the real one.
vi.mock('@tanstack/react-start', async (original) => ({
  ...(await original<object>()),
  createServerFn: () => ({
    handler: () => async () => 'of-this-login',
    validator: () => ({ handler: () => async () => null }),
    middleware: () => ({
      handler: () => async () => null,
      validator: () => ({ handler: () => async () => null }),
    }),
  }),
}))

// `/entrar` has no scripts of its own, and the picker there needs them.
it.each(['/voce', '/entrar'])(
  'a closed profile at %s is a whole page with the picker',
  async (path) => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const page = createRoute({
      getParentRoute: () => Root,
      path,
      component: () => 'a page of hers',
    })
    const router = createRouter({
      routeTree: Root.addChildren([page]),
      history: createMemoryHistory({ initialEntries: [path] }),
      context: { queryClient },
      isServer: true,
    })
    await router.load()
    const stream = await renderToReadableStream(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router as never} />
      </QueryClientProvider>,
    )
    await stream.allReady
    const html = await new Response(stream).text()
    expect(html).toMatch(/^<!DOCTYPE html><html/)
    expect(html).toContain('rel="stylesheet"')
    expect(html).not.toContain("register('/sw.js'")
    expect(html).toContain('Quem vai assistir?')
    expect(html).toContain('action="/auth/logout"')
    expect(html).not.toContain('a page of hers')
    expect(html).not.toContain('data-profile')
    // Who picks another face still has starts of this login to send.
    expect(html).toContain('data-access="of-this-login"')
  },
)
