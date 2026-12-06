import { createFileRoute } from '@tanstack/react-router'

// The keeper's form of the Link de reivindicação (#521) posts here: makes a
// new link or revokes the live one. Outside `_owner/`, as `acao.ts`: the
// handler checks the Dono itself.
export const Route = createFileRoute('/pessoas/$pessoa/reivindicacao')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveClaimKeeperAction } =
          await import('#/platform/claim-link-keeper')
        return serveClaimKeeperAction(request, params.pessoa)
      },
    },
  },
})
