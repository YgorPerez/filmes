import { createFileRoute } from '@tanstack/react-router'

// "Baixar meus dados" (#605): a GET the browser saves as a ZIP. Outside
// `_owner/`, since the page gate runs for pages, not for server handlers:
// `myDataDownload` checks the login itself. The import is inside the
// handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/meus-dados.zip')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { serveMyData } = await import('#/platform/my-data')
        return serveMyData(request)
      },
    },
  },
})
