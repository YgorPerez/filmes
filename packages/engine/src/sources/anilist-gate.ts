import { Clock, Effect } from 'effect'
import { SourceFailure } from './failure.ts'

// AniList's limit (#4198, https://docs.anilist.co/guide/rate-limiting of 2026-12): 30 requests a minute while its API is
// degraded, and a burst limiter whose size it does not say. It counts them all together, whoever they are for, so the
// process has one queue: the public scores (`AniList.ts`) and every Pessoa's list go through it, one by one.

/** 28 in a minute, however fast it answers. */
const GAP_MS = 2100
/** A longer wait is not waited for: the sync ends, and says until when. */
const LONGEST_WAIT_MS = 90_000

export class AniListGate {
  private next = 0
  private closed = { until: 0, reason: '' }
  private readonly gapMs: number

  constructor(gapMs = GAP_MS) {
    this.gapMs = gapMs
  }

  /** Nobody asks for these seconds. */
  close(now: number, seconds: number, reason: string) {
    const until = now + seconds * 1000
    if (until > this.closed.until) this.closed = { until, reason }
  }

  /** Ends when it is this request's turn. */
  readonly turn: Effect.Effect<void, SourceFailure> = Effect.suspend(() =>
    Effect.gen({ self: this }, function* () {
      const now = yield* Clock.currentTimeMillis
      const { until, reason } = this.closed
      if (until - now > LONGEST_WAIT_MS)
        return yield* new SourceFailure({
          reason,
          transient: false,
          retryAfter: Math.ceil((until - now) / 1000),
        })
      const at = Math.max(now, until, this.next)
      this.next = at + this.gapMs
      if (at > now) yield* Effect.sleep(at - now)
      // It may have closed while this one waited.
      if (this.closed.until > at) return yield* this.turn
    }),
  )
}

/** The one of this process. */
export const aniListGate = new AniListGate()
