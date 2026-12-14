import { createFileRoute } from '@tanstack/react-router'

// One of her Listas as the CSV Letterboxd's list import reads (#1301):
// `listCsvDownload` checks the Dono itself, and the engine stays out of the
// browser bundle.
export const Route = createFileRoute('/exportar/letterboxd-lista.csv')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { serveListCsvDownload } = await import('#/platform/imports')
        return serveListCsvDownload(request)
      },
    },
  },
})
