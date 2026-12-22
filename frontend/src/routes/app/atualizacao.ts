import { createFileRoute } from '@tanstack/react-router'

// The Finder app asks here whether there is an update for its runtime
// version (#2757): the Expo Updates protocol, in `platform/app-updates.ts`.
export const Route = createFileRoute('/app/atualizacao')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { serveAppUpdate, updateSettings } =
          await import('#/platform/app-updates')
        return serveAppUpdate(request, await updateSettings(request))
      },
    },
  },
})
