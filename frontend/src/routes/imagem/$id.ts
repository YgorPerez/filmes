import { createFileRoute } from '@tanstack/react-router'

// The image of a reason's card (#4527): `/imagem/tt9000101`, `/imagem/Q9001902`. Open to all, like the pages that
// already show it. The import is inside the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/imagem/$id')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { serveReasonImage } = await import('#/platform/reason-image')
        return serveReasonImage(params.id)
      },
    },
  },
})
