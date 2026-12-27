import { createFileRoute } from '@tanstack/react-router'
import { STABLE_APK } from '#/content/stable-apk'

// The stable APK at an address short enough for a TV's remote (#4021):
// Downloader follows the redirect. It asks no login.
export const Route = createFileRoute('/apk')({
  server: {
    handlers: {
      GET: () =>
        new Response(null, {
          status: 302,
          headers: { location: STABLE_APK, 'cache-control': 'no-store' },
        }),
    },
  },
})
