import { createFileRoute } from '@tanstack/react-router'

// The page under the QR of "Conectar celular" (#3035). The server draws it: a
// route with a component would weigh on the entry chunk of every page.
export const Route = createFileRoute('/controle')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { connectPhonePage } = await import('#/platform/device-page')
        return connectPhonePage(request)
      },
    },
  },
})
