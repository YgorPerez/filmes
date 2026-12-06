import { createFileRoute } from '@tanstack/react-router'

// The Stremio add-on of one Pessoa (#698): `/stremio/<token>/manifest.json`,
// the catalogs and `subtitles`. No login: the token in the path is the key,
// and the request log writes `/stremio/-/...` in its place. The import is
// inside the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/stremio/$token/$')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { serveStremioAddon } = await import('#/platform/stremio')
        return serveStremioAddon(params.token, params._splat ?? '')
      },
      OPTIONS: async () => {
        const { stremioPreflight } = await import('#/platform/stremio')
        return stremioPreflight()
      },
    },
  },
})
