import { createFileRoute } from '@tanstack/react-router'

// An Avatar of the gallery (#1951): `/avatares/fox.svg`, `/avatares/anime/amber.png`. Open to all, like the
// picker that shows it before anyone signs in. The import is inside the handler, so the browser bundle never
// carries the files.
export const Route = createFileRoute('/avatares/$')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { serveAvatar } = await import('#/platform/avatars')
        return serveAvatar(params._splat ?? '')
      },
    },
  },
})
