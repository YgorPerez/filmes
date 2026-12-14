import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { answerFetch } from '#/content/fetch-answer'
import { handleAuthRequest } from '#/platform/auth'
import { engineReady, warmEngine } from '#/platform/engine'
import { fontRequest } from '#/platform/fonts'
import { handleMcpRequest } from '#/platform/mcp-endpoint'
import { startNotificationSender } from '#/platform/notifications'
import { pwaRequest } from '#/platform/pwa'
import { requestTimings, withRequestScope } from '#/platform/request-scope'
import { withServerTiming } from '#/platform/server-timing'
import { handleTraktRequest } from '#/platform/trakt-page'
import { loggedPath, withRequestLog } from '#/platform/request-log'

// Filmes-dados reloaded into the live database as the server starts
// (`platform/engine.ts`, #104); each request waits for it.
const ready = engineReady()

// What the Galeria's live count reads, read once the engine is reloaded
// (#1085), so the first count after a restart reads warm pages.
void ready.then(() => {
  setTimeout(() => void warmEngine(), 1000).unref()
})

// The daily Avisos (#584), once the engine is reloaded: every day at 12:00
// in São Paulo, and now if today's run is missing.
void ready.then(() => startNotificationSender())

// The TanStack Start server, with each request logged without the query
// (`platform/request-log.ts`). The login's `/auth/*` answers before the app
// (`platform/auth.ts`), and so do the MCP connector's `/mcp`, `/oauth/*` and
// their `/.well-known/` metadata (`platform/mcp-endpoint.ts`), and the
// fonts' `/fonts/*` (`platform/fonts.ts`) and the installable app's
// manifest, icons, `/sw.js` and offline page (`platform/pwa.ts`), which
// need no database. A form
// the app posts by `fetch` (#235) gets its route's 303 as `{ to }`
// (`content/fetch-answer.ts`), whichever route it posted to. Each request
// runs in its own scope, where the login leaves the Conta it found
// (`platform/request-scope.ts`, #516) and the engine its calls' times,
// which go back as `Server-Timing` (`platform/server-timing.ts`, #888).
export default createServerEntry({
  fetch: withRequestLog(
    async (
      request: Request,
      ...rest: Parameters<typeof handler.fetch>[1][]
    ) => {
      const font = fontRequest(request)
      if (font) return font
      const pwa = pwaRequest(request)
      if (pwa) return pwa
      await ready
      return withRequestScope(
        async () =>
          withServerTiming(
            (await handleAuthRequest(request)) ??
              (await handleTraktRequest(request)) ??
              (await handleMcpRequest(request)) ??
              answerFetch(request, await handler.fetch(request, ...rest)),
            requestTimings(),
          ),
        `${request.method} ${loggedPath(request.url)}`,
      )
    },
  ),
})
