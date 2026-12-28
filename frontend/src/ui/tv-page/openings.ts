// How the direct files opened on this receiver lately (#4929, #4961), so that a
// later resume tries first an equivalent that opens soon (`byOpening` in
// `server/sources.ts`). It lives with the page, and never goes to disk.

/** A whole start has 8 seconds (#4323), from the tap to the moving picture. An
 * open that takes them all is slow; one within half of them leaves time for
 * the rest. In between it is neither, as a file nobody opened. */
const SLOW_MS = 8000
const PROMPT_MS = 4000
const KEPT_MS = 15 * 60_000
/** Of every title together. */
const MOST = 24

type Seen = { promptDirect: true } | { slowDirect: true }
type Opening = {
  scope: string
  file: string
  seen: Seen
  at: number
  ran: number
}

function seenIn(took: number): Seen | undefined {
  if (took >= SLOW_MS) return { slowDirect: true }
  return took <= PROMPT_MS ? { promptDirect: true } : undefined
}

/** The clock of a TV may be set back, and `performance.now` may stop while it
 * sleeps: each has to say that it is recent. */
function isRecent({ at, ran }: Opening) {
  const age = Date.now() - at
  return age >= 0 && age < KEPT_MS && performance.now() - ran < KEPT_MS
}

export class Openings {
  private _kept: Opening[] = []

  private _drop(scope: string, file: string) {
    this._kept = this._kept.filter(
      (each) => each.scope !== scope || each.file !== file,
    )
  }
  /** `scope`: whose play it was, and of what. `took`: until it could play,
   * which does not say that it then did. */
  opened(scope: string, file: string, took: number) {
    this._drop(scope, file)
    const seen = seenIn(took)
    if (!seen) return
    const [at, ran] = [Date.now(), performance.now()]
    this._kept.push({ scope, file, seen, at, ran })
    this._kept = this._kept.filter(isRecent).slice(-MOST)
  }
  /** It did not open, or broke: it does not go ahead of others for having been
   * prompt. A slow one stays behind them. */
  failed(scope: string, file: string) {
    if ('promptDirect' in (this.of(scope)?.[file] ?? {}))
      this._drop(scope, file)
  }
  /** What the resolver is told, by file. */
  of(scope: string): Record<string, Seen> | undefined {
    this._kept = this._kept.filter(isRecent)
    const own = this._kept.filter((each) => each.scope === scope)
    if (!own.length) return
    const seen: Record<string, Seen> = {}
    for (const each of own) seen[each.file] = each.seen
    return seen
  }
}
