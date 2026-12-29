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

type Seen =
  | { promptDirect: true }
  | { slowDirect: true }
  | { failedDirect: true }
/** How long a direct file took until it could play, which does not say that it
 * then did; or that it did not open, or that it broke once it played. */
export type Opened = number | 'failed' | 'broke'
type Opening = {
  scope: string
  file: string
  seen: Seen
  at: number
  ran: number
}

function seenIn(took: number | 'failed'): Seen | undefined {
  if (took === 'failed') return { failedDirect: true }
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
  private readonly _recordings = new Map<string, string>()

  /** She picked this gravação de cinema by hand: `scope` goes back to it while
   * the page lives (#4331). */
  picked(scope: string, file: string) {
    this._recordings.set(scope, file)
  }
  /** A clean copy plays: `scope` goes back to none. */
  unpicked(scope: string) {
    this._recordings.delete(scope)
  }
  /** What the resolver is told of it. */
  pickOf(scope: string) {
    const preferredFile = this._recordings.get(scope)
    return (
      preferredFile && { preferredFile, pickedFile: true, handPicked: true }
    )
  }

  /** `scope`: whose play it was, and of what. One that did not open is not tried
   * first again while that is recent (#4959). One that broke only stops going
   * ahead for having been prompt. */
  saw(scope: string, file: string, how: Opened) {
    const had = this.of(scope)?.[file]
    if (how === 'broke' && !(had && 'promptDirect' in had)) return
    this._kept = this._kept.filter(
      (each) => each.scope !== scope || each.file !== file,
    )
    const seen = how === 'broke' ? undefined : seenIn(how)
    if (!seen) return
    const [at, ran] = [Date.now(), performance.now()]
    this._kept.push({ scope, file, seen, at, ran })
    this._kept = this._kept.filter(isRecent).slice(-MOST)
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
