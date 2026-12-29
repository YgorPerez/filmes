import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import {
  consentGate,
  handleAuthRequest,
  startSignUpSweep,
} from '#/platform/owners'
import { startUncollectedSweep } from '#/platform/households'
import { finishAsked } from '#/platform/google-wait'
import {
  appEngine,
  engineReady,
  logEngineError,
  warmEngine,
} from '#/platform/engine'
import { startClosingStarts } from '../server/playback-starts'
import { approvalRequestRedirect } from '#/platform/approval-address'
import { fontRequest, pwaRequest } from '#/platform/pwa'
import { handleMcpRequest } from '#/platform/mcp-endpoint'
import {
  handleFailureReports,
  handlePageSpeed,
  keepServerFailure,
  readSourceMaps,
  startNotificationSender,
  tellAdmins,
  tellNewcomers,
  warmVisitorHome,
} from '#/platform/operations'
import { appUnseenSends } from '#/platform/film-page'
import {
  serverWaitMs,
  requestMs,
  requestServerWaitMs,
  requestTimings,
  withProfileRefusal,
  withRequestScope,
  withServerTiming,
  loggedPath,
  serverEnv,
  watchThread,
  withRequestLog,
} from '#/platform/server-env'
import { receiveServerFailures, serverFailed } from '#/platform/server-failures'
import { previewForBot } from '#/platform/preview-bot'
import { profileRefusal } from '#/platform/profile-session'
import { handleServiceRequest } from '#/platform/service-pages'
import { openPageResponse } from '#/platform/open-page'
import { tvPage } from '#/platform/tv-page'

// Filmes-dados reloaded into the live database as the server starts
// (`platform/engine.ts`, #104); each request waits for it.
const ready = engineReady()

// What the Galeria's live count reads and the seed grids, read once the
// engine is reloaded (#1085, #1557), so the first Dono after a restart does
// not wait. `/saude` says `aquecendo` until it is over (#1798).
void warmEngine(warmVisitorHome)

// The daily Avisos (#584), once the engine is reloaded: every day at 12:00
// in São Paulo, and now if today's run is missing.
void ready.then(() => startNotificationSender())

// The sign-ups' IP summaries, gone within ten minutes after their hour
// (#2531, `platform/owners.ts`), as the privacy policy says.
startSignUpSweep()

// The TVs a Dono confirmed that never came for their grant, out of the Casa
// (#4636, `platform/households.ts`).
void ready.then(() => startUncollectedSweep())

// The playback starts nobody tells more of, into their rows (#4329).
void ready.then(() => startClosingStarts(appEngine, logEngineError))

// The malls' listings, read before anyone opens Cinemas (#4791). A replay
// (`FILMES_GRAVACOES`) reads them only when a page asks.
if (import.meta.env.PROD && !process.env.FILMES_GRAVACOES)
  void ready.then(async () => {
    const { startCinemaReads } = await import('#/platform/cinema-schedules')
    startCinemaReads()
  })

// The Não vi holds whose Desfazer ran out while no process had their timer
// (a restart, the other container), sent to Trakt now; the timer for the
// rest (#2029, `platform/unsee.ts`).
void ready.then(() => appUnseenSends().start())

// The server's failures (#2929), into the Relatórios de falha: what a server function throws (`start.ts`), an engine run
// that ends as `internal` (`platform/server-env.ts`), what an address of the app throws (`answer`, below), what fails
// with no request, and a page that fails as React draws it, which only reaches React's log.
receiveServerFailures(keepServerFailure)
readSourceMaps()
if (import.meta.env.PROD) {
  // What holds the thread for over 1 s, into the log (#5288).
  watchThread()
  process.on('unhandledRejection', (error) => void serverFailed(error))
  process.on('uncaughtException', (error) => void serverFailed(error))
  const { error: log } = console
  console.error = (...said: unknown[]) => {
    log(...said)
    if (String(said[0]).startsWith('Error in renderTo')) serverFailed(said[1])
  }
}

// The TanStack Start server, with each request logged without the query
// (`platform/server-env.ts`). The login's `/auth/*` answers before the app
// (`platform/auth.ts`), and so do the MCP connector's `/mcp`, `/oauth/*` and
// their `/.well-known/` metadata (`platform/mcp-endpoint.ts`), and the
// fonts' `/fonts/*` (`platform/pwa.ts`) and the installable app's
// manifest, icons, `/sw.js` and offline page (`platform/pwa.ts`), which
// need no database, and the way to an approval whose device id reads as a
// number (`platform/approval-address.ts`, #3039). Each request
// runs in its own scope, where the login leaves the Conta it found
// (`platform/server-env.ts`, #516) and the engine its calls' times,
// which go back as `Server-Timing` (`platform/server-env.ts`, #888). A
// link-preview bot sent to `/entrar` gets the default preview instead
// (`platform/preview-bot.ts`, #2058), and an open page a visitor got may be
// kept for 10 minutes (`platform/open-page.ts`, #2061). A page asked by a
// Conta that has not given the sign-up step goes to `/aceite` (#2534).
/** The answer of the server's own routes, in order, or null for the app. */
async function ownRoute(request: Request): Promise<Response | null> {
  for (const route of [
    (r: Request) => handleAuthRequest(r, finishAsked),
    handleServiceRequest,
    (r: Request) =>
      handleMcpRequest(r, {
        tellAdmins: (news) => void tellAdmins(news),
        tellNewcomers: () => void tellNewcomers(),
      }),
    consentGate,
    // `/tv` in a TV's own browser (#4024); the app keeps it for the rest. And
    // the page of Finder's Cast receiver (#4029).
    tvPage,
    handleFailureReports,
    handlePageSpeed,
  ]) {
    const response = await route(request)
    if (response) return response
  }
  return null
}

async function answer(
  request: Request,
  ...rest: Parameters<typeof handler.fetch>[1][]
) {
  try {
    return previewForBot(
      request,
      (await ownRoute(request)) ??
        openPageResponse(await handler.fetch(request, ...rest)),
      serverEnv().APP_ORIGIN,
    )
  } catch (error) {
    const refusal = profileRefusal(error)
    if (refusal) return refusal
    serverFailed(error)
    throw error
  }
}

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
      const approval = approvalRequestRedirect(request)
      if (approval) return approval
      await ready
      return withRequestScope(
        async () =>
          withProfileRefusal(
            withServerTiming(
              await answer(request, ...rest),
              requestTimings(),
              requestMs(),
              requestServerWaitMs(),
            ),
          ),
        `${request.method} ${loggedPath(request.url)}`,
        request.signal,
        serverWaitMs(request),
      )
    },
  ),
})
