import { TanStackDevtools } from '@tanstack/react-devtools'
import { ReactQueryDevtoolsPanel } from '@tanstack/react-query-devtools'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'

const PLUGINS = [
  {
    name: 'TanStack Query',
    render: <ReactQueryDevtoolsPanel />,
    defaultOpen: true,
  },
  {
    name: 'TanStack Router',
    render: <TanStackRouterDevtoolsPanel />,
    defaultOpen: true,
  },
]

/** What Query and the Router hold, in one panel (#3493). Only `pnpm dev`
 * loads it (`routes/__root.tsx`); the build fails if it carries any of it
 * (`scripts/third-party-notices.ts`). It opens from a slim tab at the right
 * edge, off the bars and the posters, and never in a browser a test or a
 * capture drives. */
export default function Devtools() {
  return (
    <TanStackDevtools
      plugins={PLUGINS}
      config={{ triggerEdge: 'right', hideInAutomation: true }}
    />
  )
}
