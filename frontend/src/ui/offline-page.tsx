import { formButtonClass } from './ds/button-class'
import { OFFLINE } from './account-labels'
import { OutsideShell } from './outside-shell'

// The page the service worker shows when a navigation finds no network (#576): the bar with the Finder mark, the lead and
// "Tentar de novo". The server renders it once, with a standalone reader (`platform/pwa.ts`), and the service worker keeps it
// in its cache, so it opens at whatever address the navigation was for; "Tentar de novo" is a form with no action,
// which asks for that address again.

/** The offline page, alone: no Dono, no tabs. */
export function OfflinePage() {
  return (
    <OutsideShell>
      <main className="mx-auto flex w-full max-w-[720px] flex-col gap-2xl px-2xl py-3xl">
        <div className="flex flex-col gap-xs">
          <h1 className="font-display text-page-title text-balance">
            {OFFLINE.title}
          </h1>
          <p className="max-w-[60ch] text-pretty text-ink-2">{OFFLINE.lead}</p>
        </div>
        <form method="get" className="flex flex-wrap gap-sm">
          <button type="submit" className={formButtonClass()}>
            {OFFLINE.retry}
          </button>
          <button
            type="button"
            className={formButtonClass({ variant: 'option' })}
          >
            Voltar
          </button>
        </form>
      </main>
    </OutsideShell>
  )
}
