import { viewerTheme, viewingPath } from '@filmes/finder/viewer-theme'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { createContext, use, type JSX, type ReactNode } from 'react'
import { AppShell, OpenShell, type ShellOwner } from '../shell'

// The frame of a screen's Web story (`Screens/<Screen>/Web`, #2723): the
// page's piece, fed by props, at the screen's address under a router, in the
// frame a person sees it in (the app shell with its tabs, a visitor's bar, or
// none) and in the theme the app gives that address. The router is built and
// loaded before the story draws, so the page draws at once; every address
// leads to the story, and a link in it stays a plain link.

/** The Dono of every screen story: Bruno, as in the e2e's fixture. */
export const STORY_OWNER: ShellOwner = {
  name: 'Bruno',
  person: 'bruno',
  admin: false,
  email: 'bruno@example.com',
}

type Frame = 'owner' | 'visitor' | 'none'

const Slot = createContext<ReactNode>(null)

function StorySlot() {
  return use(Slot)
}

function makeRouter(path: string) {
  const root = createRootRoute()
  const page = createRoute({
    getParentRoute: () => root,
    path: '$',
    component: StorySlot,
  })
  return createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient: new QueryClient() },
  })
}

type Loaded = { router: ReturnType<typeof makeRouter> }

function framed(frame: Frame, path: string, children: ReactNode) {
  if (frame === 'owner')
    return (
      <AppShell owner={STORY_OWNER} path={path.split('?')[0]!} alert={null}>
        {children}
      </AppShell>
    )
  if (frame === 'visitor')
    return (
      <OpenShell owner={null} path={path}>
        {children}
      </OpenShell>
    )
  return children
}

/** A screen story's loaders and decorators: the page at `path`, in its
 * `frame` (the Dono's app shell unless told otherwise). */
export function onScreen(path: string, frame: Frame = 'owner') {
  // Typed apart from Storybook's `Loader` and `Decorator`, which carry the
  // args of one story: these fit the meta of any.
  const loaders: Array<() => Promise<Loaded>> = [
    async () => {
      const router = makeRouter(path)
      await router.load()
      return { router } satisfies Loaded
    },
  ]
  const decorators: Array<
    (Story: () => ReactNode, context: { loaded: unknown }) => JSX.Element
  > = [
    (Story, { loaded }) => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      })
      const { router } = loaded as Loaded
      return (
        <div
          data-theme={viewerTheme(viewingPath(path.split('?')[0]!))}
          className="min-h-dvh bg-canvas font-ui text-fg"
        >
          <QueryClientProvider client={queryClient}>
            <Slot value={framed(frame, path, <Story />)}>
              <RouterProvider router={router} />
            </Slot>
          </QueryClientProvider>
        </div>
      )
    },
  ]
  return {
    loaders,
    decorators,
    parameters: { layout: 'fullscreen' as const },
  }
}
