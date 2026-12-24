import { createFileRoute } from '@tanstack/react-router'

// The bundle and the assets of an update the app was offered (#2757).
export const Route = createFileRoute('/app/atualizacao/arquivos/$')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const { serveAppUpdateFile, updateSettings } =
          await import('#/platform/app-updates')
        return serveAppUpdateFile(
          params._splat ?? '',
          await updateSettings(request),
        )
      },
    },
  },
})
