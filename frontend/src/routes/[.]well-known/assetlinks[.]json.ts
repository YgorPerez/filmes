import { createFileRoute } from '@tanstack/react-router'

// Verified App Links (#2756): Android reads which app opens the site's links
// here, in `platform/app-links.ts`.
export const Route = createFileRoute('/.well-known/assetlinks.json')({
  server: {
    handlers: {
      GET: async () => {
        const { serveAssetLinks } = await import('#/platform/app-links')
        return serveAssetLinks(process.env)
      },
    },
  },
})
