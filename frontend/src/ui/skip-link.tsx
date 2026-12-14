import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { SHELL } from './shell.copy'

// "Pular para o conteúdo" (#1060): the first stop of the Tab key on every
// page, hidden until it has the focus, so the keyboard skips the tab bar
// and lands on the page. The shells (`shell.tsx`, `outside-shell.tsx`)
// draw it first and wrap the page in `SkipTarget`. Small on purpose: the
// entry chunk carries it (AGENTS.md, "Peso do JavaScript").

const TARGET = 'conteudo'

/** The link, out of sight until the keyboard reaches it. */
export function SkipLink() {
  return (
    <AppLink
      href={`#${TARGET}`}
      className="sr-only z-30 rounded-md bg-raised px-4 py-3 font-ui text-control-m text-brand-ink underline underline-offset-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:min-h-11 focus:outline-2 focus:outline-offset-2 focus:outline-brand-ink"
    >
      {SHELL.skip}
    </AppLink>
  )
}

/** Where the link lands: the page, past the bars. It takes the focus from
 * the link, so the next Tab goes on from there. A page marked `data-fill`
 * (`SessionFrame`) takes the window's height left, so its action bar can
 * sit at the foot on a short page (#1532). */
export function SkipTarget({ children }: { children: ReactNode }) {
  return (
    <div
      id={TARGET}
      tabIndex={-1}
      className="outline-none has-[>[data-fill]]:flex has-[>[data-fill]]:flex-1 has-[>[data-fill]]:flex-col min-[900px]:scroll-mt-16"
    >
      {children}
    </div>
  )
}
