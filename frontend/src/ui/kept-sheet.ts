import { useSyncExternalStore } from 'react'
import { subscribe, useCameFrom } from './came-from'

// A name in a film's sheet (an actor, a director, the crew) is a link to `/nome/<QID>` (#1534). Back from there
// brings the sheet back open on the same film: as she taps the name, the sheet keeps the film (and what the screen
// under it needs to be the same, `state`: the swipe's turns) in this tab's storage, under the address it was opened
// at; the screen that opens the sheet takes it once, as it comes back to that address. Kept a while only, so an old
// one never opens a sheet by surprise. Storage that throws or is missing keeps nothing, and Back shows the screen
// alone. "Abrir página" keeps it the same way (#1585): opened from a vote, the film's page says "Voltar à votação"
// (`keptVote`), and the link and Back both come to the same card. Code, not a piece.

const KEY = 'filmes-ficha-volta'

/** How long a kept sheet waits for Back. */
const FRESH_MS = 30 * 60 * 1000

export type KeptSheet = {
  film: string
  /** The section the sheet was opened on (#1534: "Fatos de cada um"). */
  section?: 'people'
  /** What the screen under the sheet keeps for itself. */
  state?: unknown
  /** The sheet is a vote's card (#1585): the film's page leads back to
   * it. */
  vote?: true
}

/** Where she was in the title's page inside the sheet (#2975): the tab's
 * anchor and how far down. */
type SheetPlace = { tab?: string; scroll: number }

type Stored = KeptSheet & { at: string; when: number; place?: SheetPlace }

/** The place of the last sheet taken back, until its page takes it. */
let taken: (SheetPlace & { film: string }) | null = null

const placeIn = (body: Element | null | undefined): SheetPlace | undefined =>
  body
    ? {
        tab:
          body
            .querySelector('[data-title-tabs] [aria-selected="true"]')
            ?.getAttribute('aria-controls') ?? undefined,
        scroll: body.scrollTop,
      }
    : undefined

/** Where she left the sheet of `film`, when Back opens it again: a search
 * opens its sheet from the history, before anything takes the kept one. */
function placeOf(film: string): SheetPlace | undefined {
  if (taken?.film === film) return taken
  const kept = stored()
  return kept?.film === film ? kept.place : undefined
}

/** The tab the sheet of `film` was left on, when Back opened it again. */
export const restoredTab = (film: string): string | null =>
  placeOf(film)?.tab ?? null

/** Puts the sheet around `node` back where she left it, once. */
export function restorePlace(film: string, node: Element | null) {
  const body = node?.closest('[data-sheet-body]')
  const place = placeOf(film)
  if (body && place) body.scrollTop = place.scroll
  taken = null
  const kept = stored()
  if (kept?.place) write({ ...kept, place: undefined })
}

const here = () => `${window.location.pathname}${window.location.search}`

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

function write(kept: Stored) {
  try {
    storage()?.setItem(KEY, JSON.stringify(kept))
  } catch {
    // Storage full or off: Back shows the screen alone.
  }
}

/** Keeps `kept` for Back to this address. */
const keepSheet = (kept: KeptSheet, body: Element | null | undefined) =>
  write({ ...kept, at: here(), when: Date.now(), place: placeIn(body) })

/** What is kept for this address and still fresh. */
function stored(): Stored | null {
  try {
    const kept = JSON.parse(storage()?.getItem(KEY) ?? '{}') as Partial<Stored>
    return typeof kept.film === 'string' &&
      kept.at === here() &&
      typeof kept.when === 'number' &&
      Date.now() - kept.when <= FRESH_MS
      ? (kept as Stored)
      : null
  } catch {
    return null
  }
}

/** The sheet kept for this address, if any, left in place. */
export function peekSheet(): KeptSheet | null {
  const kept = stored()
  return (
    kept && {
      film: kept.film,
      ...(kept.section === 'people' && { section: 'people' as const }),
      ...(kept.state !== undefined && { state: kept.state }),
      ...(kept.vote === true && { vote: true as const }),
    }
  )
}

/** The vote a sheet was kept from (#1585), still fresh: its address,
 * wherever she is now; else null. */
function keptVote(): string | null {
  try {
    const raw = storage()?.getItem(KEY)
    if (!raw) return null
    const kept = JSON.parse(raw) as Partial<Stored>
    return kept.vote === true &&
      typeof kept.at === 'string' &&
      typeof kept.when === 'number' &&
      Date.now() - kept.when <= FRESH_MS
      ? kept.at
      : null
  } catch {
    return null
  }
}

/** Whether a click opens the link here: the left button, no key held,
 * no other tab. */
const plain = (event: MouseEvent, link: Element | null | undefined) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey &&
  !link?.getAttribute('target')

/** The "Abrir página" link's click (#1585): a plain one keeps the sheet
 * (`kept()`) for Back, as a name's does. */
export const keepOnOpen =
  (kept: () => KeptSheet) =>
  (event: { nativeEvent: MouseEvent; currentTarget: Element }) => {
    if (plain(event.nativeEvent, event.currentTarget))
      keepSheet(
        kept(),
        event.currentTarget
          .closest('dialog')
          ?.querySelector('[data-sheet-body]'),
      )
  }

/** The sheet kept for this address, taken: a second Back, or a reload,
 * opens the screen alone. With `film`, only that film's. */
export function takeSheet(film?: string): KeptSheet | null {
  const kept = peekSheet()
  if (!kept || (film !== undefined && kept.film !== film)) return null
  const place = stored()?.place
  taken = place ? { ...place, film: kept.film } : null
  try {
    storage()?.removeItem(KEY)
  } catch {
    // Nothing to take back.
  }
  return kept
}

/** A ref for a sheet's body: a plain click on the link of a name, or of
 * another title (#2978), inside it keeps the sheet (`kept()`) for Back. A click for a new tab leaves this
 * screen as it is. A native listener in the capture phase, so the link's
 * own click goes on as before. */
export function nameClicks(kept: () => KeptSheet) {
  return (node: HTMLElement | null) => {
    if (node === null) return
    const listen = (event: MouseEvent) => {
      const target = event.target as Element | null
      const link = target?.closest?.('a[href]')
      const href = link?.getAttribute('href') ?? ''
      if (!/^\/(?:nome|filme|serie)\//.test(href) || !plain(event, link)) return
      keepSheet(kept(), node.closest('[data-sheet-body]'))
    }
    node.addEventListener('click', listen, true)
    return () => node.removeEventListener('click', listen, true)
  }
}

/** The vote's card she opened this page from (#1585): the address of the
 * vote, which kept the card's sheet as she tapped "Abrir página", when she
 * came here from it (or the way in is not known, a page the server drew);
 * else null. Null on the server: the storage is the tab's. */
export function useVoteBack(): string | null {
  const came = useCameFrom()
  const vote = useSyncExternalStore(subscribe, keptVote, () => null)
  if (vote === null) return null
  // By the path: the router may write the vote's query its own way.
  const path = (href: string) => href.split(/[?#]/)[0]
  return came === null || path(came.href) === path(vote) ? vote : null
}
