import { formButtonClass } from './ds/button-class'
import { OFFLINE, type SLOW } from './account-labels'
import { TAB_HREFS } from './came-from'
import { PAGE_TITLE } from './ds/page-title'
import { TabBar } from './ds/tab-bar'
import { SkipLink, SkipTarget } from './outside-shell'

// The page the service worker shows when a navigation finds no network (#576): the app's tabs, the lead and
// "Tentar de novo". The server renders it once, with a standalone reader (`platform/pwa.ts`), and the service worker keeps it
// in its cache, so it opens at whatever address the navigation was for; "Tentar de novo" is a form with no action,
// which asks for that address again.

/** The offline page: every tab as a plain link and none current, since it
 * knows neither the Dono nor the address it stands in for (#2634). In a
 * verified tab, the offline reader lets them open the pages saved there. */
export function OfflinePage({
  copy = OFFLINE,
}: {
  /** What it says: `SLOW` on a cold open the server is slow to answer. */
  copy?: typeof OFFLINE | typeof SLOW
}) {
  return (
    <div className="flex min-h-dvh flex-col pb-tab-room min-[900px]:pb-0">
      <SkipLink />
      <TabBar hrefs={TAB_HREFS} />
      <SkipTarget>
        <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8">
          <div className="flex flex-col gap-1">
            <h1 className={PAGE_TITLE}>{copy.title}</h1>
            <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
              {copy.lead}
            </p>
          </div>
          <form method="get" className="flex flex-wrap gap-sm">
            <button type="submit" className={formButtonClass()}>
              {copy.retry}
            </button>
            <button
              type="button"
              className={formButtonClass({ variant: 'option' })}
            >
              Voltar
            </button>
          </form>
        </main>
      </SkipTarget>
    </div>
  )
}
