import { createFileRoute } from '@tanstack/react-router'

// A phone opens Finder on a TV with this address (#4924), which the app there
// answers by itself. A TV without the app gets here, and sees how to install
// it. The code is after the `#`: no server sees it.
export const Route = createFileRoute('/abrir-na-tv')({
  server: {
    handlers: {
      GET: () =>
        new Response(null, {
          status: 302,
          headers: { location: '/na-tv', 'cache-control': 'no-store' },
        }),
    },
  },
})
