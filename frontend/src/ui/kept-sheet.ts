// A name in a film's sheet (an actor, a director, the crew) is a link to `/nome/<QID>` (#1534). Back from there
// brings the sheet back open on the same film: as she taps the name, the sheet keeps the film (and what the screen
// under it needs to be the same, `state`: the swipe's turns) in this tab's storage, under the address it was opened
// at; the screen that opens the sheet takes it once, as it comes back to that address. Kept a while only, so an old
// one never opens a sheet by surprise. Storage that throws or is missing keeps nothing, and Back shows the screen
// alone. "Abrir página" keeps it the same way (#1585): opened from a vote, the film's page says "Voltar à votação"
// (`keptVote`), and the link and Back both come to the same card. Code, not a piece.
// What keeps a sheet is in `keep-sheet.ts`: Explorar only takes one back, and loads this file alone.

export const KEY = 'filmes-ficha-volta'

/** How long a kept sheet waits for Back. */
export const FRESH_MS = 30 * 60 * 1000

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
export type SheetPlace = { tab?: string; scroll: number }

export type Stored = KeptSheet & {
  at: string
  when: number
  place?: SheetPlace
}

/** The place of the last sheet taken back, until its page takes it. */
let taken: (SheetPlace & { film: string }) | null = null

/** Where she left the sheet of `film`, when Back opens it again: a search
 * opens its sheet from the history, before anything takes the kept one. */
function placeOf(film: string): SheetPlace | undefined {
  if (taken?.film === film) return taken
  const kept = stored()
  return kept?.film === film ? kept.place : undefined
}

/** Whether Back opened the sheet of `film` again. */
export const isRestored = (film: string) => placeOf(film) !== undefined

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

export const here = () => `${window.location.pathname}${window.location.search}`

export function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export function write(kept: Stored) {
  try {
    storage()?.setItem(KEY, JSON.stringify(kept))
  } catch {
    // Storage full or off: Back shows the screen alone.
  }
}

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
