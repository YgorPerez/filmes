import { createFileRoute } from '@tanstack/react-router'

// The VAPID public key the browser passes to `pushManager.subscribe` (#577,
// ADR 0011). Public by design; 404 while the VPS has no key. The import is
// inside the handler, so the browser bundle never sees `node:crypto`.
export const Route = createFileRoute('/avisos/chave')({
  server: {
    handlers: {
      GET: async () => {
        const { serveVapidPublicKey } = await import('#/platform/operations')
        return serveVapidPublicKey()
      },
    },
  },
})
