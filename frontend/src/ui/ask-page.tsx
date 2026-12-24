import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { FILTER_SCREEN_WORDS } from '@filmes/finder/filter-facets'
import { useBackLevels } from './ds/back-levels'
import { IconButton } from './ds/button'

// The pages of O que assistir? and Editar o pedido (#3191, D28 of spec #3166): what a line's Ver todos and each row
// opens, the whole screen on a phone and a box in the middle from 900px, as Filtros. A page is drawn in the form, where
// it is, and only hidden while it is closed: its fields post, are kept in the draft and are refused as any other. So it
// is no dialog of Base UI, which draws in a portal out of the form.

/** The page open, and the field it opens on: a refusal's. */
type Open<Page extends string> = { page: Page; field?: string }

/** The pages, one open at a time. Back closes it and stays on the screen
 * (#2717). */
export function useAskPages<Page extends string>(start: Page | null) {
  const [at, setAt] = useState<Open<Page> | null>(
    start === null ? null : { page: start },
  )
  const close = () => setAt(null)
  const leave = useBackLevels(at === null ? 0 : 1, close)
  return {
    at,
    show: (page: Page, field?: string) => setAt({ page, field }),
    close,
    /** Takes the page's entry out of the history, then runs `then`: what
     * sends the form does it first, and one Back from there returns here. */
    leave,
  }
}

export type AskPages<Page extends string> = ReturnType<typeof useAskPages<Page>>

/** Makes `page` the one part of the document that answers; the way back.
 * What opens over it later (a list, a toast) is not touched. */
function onlyAnswers(page: HTMLElement) {
  const silenced: HTMLElement[] = []
  for (
    let node: HTMLElement | null = page;
    node && node !== document.body;
    node = node.parentElement
  )
    for (const other of node.parentElement?.children ?? [])
      if (other instanceof HTMLElement && other !== node && !other.inert) {
        other.inert = true
        silenced.push(other)
      }
  return () => {
    for (const other of silenced) other.inert = false
  }
}

/** The focus goes to the page's field, or to its way back, and comes back
 * to what opened it. */
function usePageFocus(open: boolean, field: string | undefined) {
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = page.current
    if (!open || !node) return
    const opener = document.activeElement
    const answers = onlyAnswers(node)
    const target =
      field === undefined
        ? null
        : (node.querySelector<HTMLElement>(`[name="${field}"]`) ??
          node.querySelector<HTMLElement>('input:not([type=hidden])'))
    if (target) {
      target.scrollIntoView({ block: 'center' })
      target.focus({ preventScroll: true })
    } else node.querySelector<HTMLElement>('header button')?.focus()
    return () => {
      answers()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [open, field])
  return page
}

export function AskPage<Page extends string>({
  id,
  page,
  title,
  pages,
  foot,
  children,
}: {
  id: string
  page: Page
  title: string
  pages: AskPages<Page>
  /** What sends the form, in sight here too. */
  foot: ReactNode
  children: ReactNode
}) {
  const heading = useId()
  const open = pages.at?.page === page
  const ref = usePageFocus(open, open ? pages.at?.field : undefined)
  return (
    <div ref={ref} hidden={!open} className="fixed inset-0 z-50 flex">
      {/* The room around the box, from 900px: a tap there goes back too. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={pages.close}
        className="absolute inset-0 cursor-default bg-scrim"
      />
      {/* Never `showModal`: the lists it opens draw in a portal, under
          the top layer. */}
      <dialog
        id={id}
        open
        aria-modal="true"
        aria-labelledby={heading}
        onKeyDown={(event) => {
          // A list open over the page takes its own Esc.
          if (event.key !== 'Escape' || event.defaultPrevented) return
          if (event.currentTarget.contains(event.target as Node)) pages.close()
        }}
        className="relative m-0 flex h-dvh max-h-none w-full max-w-none flex-col border-0 bg-raised p-0 text-fg min-[900px]:m-auto min-[900px]:h-[min(90dvh,860px)] min-[900px]:w-180 min-[900px]:overflow-hidden min-[900px]:rounded-lg"
      >
        <header className="flex min-h-14 shrink-0 items-center gap-1 border-b border-line px-1 py-1">
          <IconButton
            className="size-12 shrink-0"
            icon="back"
            label={FILTER_SCREEN_WORDS.back}
            onClick={pages.close}
          />
          <h2 id={heading} className="min-w-0 flex-1 text-title-m">
            {title}
          </h2>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-section overflow-y-auto overscroll-contain px-gutter py-4">
          {children}
        </div>
        <footer className="shrink-0 border-t border-line bg-raised px-gutter pt-3 pb-sheet-foot">
          {foot}
        </footer>
      </dialog>
    </div>
  )
}
