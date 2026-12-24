import { createFileRoute } from '@tanstack/react-router'

// Her Watchlist as the CSV Letterboxd's watchlist imports (#1301), as
// `letterboxd[.]csv.ts` serves her diary: `csvDownload` checks the Dono
// itself, and the engine stays out of the browser bundle.
export const Route = createFileRoute('/exportar/letterboxd-watchlist.csv')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { serveCsvDownload } = await import('#/platform/imports')
        return serveCsvDownload(request, 'letterboxd-watchlist')
      },
    },
  },
})
