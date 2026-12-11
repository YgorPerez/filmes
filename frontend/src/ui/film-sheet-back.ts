// A name in a film's sheet (an actor, a director, the crew) is a link to
// `/nome/<QID>` (#1534). Back from there brings the sheet back open on the
// same film: as she taps the name, the sheet keeps the film (and what the
// screen under it needs to be the same, `state`: the swipe's turns) in
// this tab's storage, under the address it was opened at; the screen that
// opens the sheet takes it once, as it comes back to that address. Kept a
// while only, so an old one never opens a sheet by surprise. Storage that
// throws or is missing keeps nothing, and Back shows the screen alone.
// Code, not a piece.

const KEY = 'filmes-ficha-volta'

/** How long a kept sheet waits for Back. */
const FRESH_MS = 30 * 60 * 1000

export type KeptSheet = {
  film: string
  /** The section the sheet was opened on (#1534: "Fatos de cada um"). */
  section?: 'people'
  /** What the screen under the sheet keeps for itself. */
  state?: unknown
}

type Stored = KeptSheet & { at: string; when: number }

const here = () => `${window.location.pathname}${window.location.search}`

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

/** Keeps `kept` for Back to this address. */
function keepSheet(kept: KeptSheet) {
  try {
    storage()?.setItem(
      KEY,
      JSON.stringify({ ...kept, at: here(), when: Date.now() }),
    )
  } catch {
    // Storage full or off: Back shows the screen alone.
  }
}

/** The sheet kept for this address, if any, left in place. */
export function peekSheet(): KeptSheet | null {
  try {
    const raw = storage()?.getItem(KEY)
    if (!raw) return null
    const kept = JSON.parse(raw) as Partial<Stored>
    if (
      typeof kept.film !== 'string' ||
      kept.at !== here() ||
      typeof kept.when !== 'number' ||
      Date.now() - kept.when > FRESH_MS
    )
      return null
    return {
      film: kept.film,
      ...(kept.section === 'people' && { section: 'people' as const }),
      ...(kept.state !== undefined && { state: kept.state }),
    }
  } catch {
    return null
  }
}

/** The sheet kept for this address, taken: a second Back, or a reload,
 * opens the screen alone. With `film`, only that film's. */
export function takeSheet(film?: string): KeptSheet | null {
  const kept = peekSheet()
  if (!kept || (film !== undefined && kept.film !== film)) return null
  try {
    storage()?.removeItem(KEY)
  } catch {
    // Nothing to take back.
  }
  return kept
}

/** A ref for a sheet's body: a plain click on a name's link inside it
 * keeps the sheet (`kept()`) for Back. A click for a new tab leaves this
 * screen as it is. A native listener in the capture phase, so the link's
 * own click goes on as before. */
export function nameClicks(kept: () => KeptSheet) {
  return (node: HTMLElement | null) => {
    if (node === null) return
    const listen = (event: MouseEvent) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const target = event.target as Element | null
      const link = target?.closest?.('a[href]')
      const href = link?.getAttribute('href') ?? ''
      if (!href.startsWith('/nome/') || link?.getAttribute('target')) return
      keepSheet(kept())
    }
    node.addEventListener('click', listen, true)
    return () => node.removeEventListener('click', listen, true)
  }
}
