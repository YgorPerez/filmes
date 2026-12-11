import { createFileRoute } from '@tanstack/react-router'

// The guest's Sagas on "Traga o seu gosto" post here (#1490).
// `linkSagaAction` checks the link and the guest itself, and the engine
// stays out of the browser bundle.
export const Route = createFileRoute('/participar/sagas')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveLinkSaga } = await import('#/platform/link-sagas')
        return serveLinkSaga(request)
      },
    },
  },
})
