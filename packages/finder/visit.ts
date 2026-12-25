// One visit to the app (#3633). Android may destroy the app's activity while
// the player is over it, on a TV short of memory, and create it again when
// she leaves the player. The JavaScript goes on running, but the pages start
// from nothing: what they need to come back as she left them stays here. It
// ends when she closes the app.

type Emitter = {
  addListener(
    event: string,
    listener: (data: never) => void,
  ): { remove(): void }
}

/** What the native side says of a play. Said with no page there to hear it,
 * it waits for the pages that come back. */
const PLAYER_EVENTS = [
  'FinderPlaying',
  'FinderPlayback',
  'FinderPlaybackSettings',
  'FinderPlaybackRecovery',
  'FinderPlayerDetails',
  'FinderRemoteHome',
  'FinderLeftCasa',
] as const
type PlayerEvent = (typeof PLAYER_EVENTS)[number]

export function appVisit(emitter: Emitter) {
  let begun = false
  let up = false
  const kept = new Map<string, unknown>()
  const waiting = new Map<PlayerEvent, unknown>()
  const open = new Map<PlayerEvent, (data: never) => void>()
  for (const event of PLAYER_EVENTS)
    emitter.addListener(event, (data) => {
      const listener = open.get(event)
      if (listener) listener(data)
      else if (begun) waiting.set(event, data)
    })
  emitter.addListener('FinderClosed', () => {
    begun = false
    kept.clear()
    waiting.clear()
  })
  return {
    /** The pages are up. Returns how to say that they are not. */
    begin() {
      begun = up = true
      return () => void (up = false)
    },
    /** The activity is coming back, and its pages are not drawn yet. */
    returning: () => begun && !up,
    /** Whether the pages coming up were already up in this visit. */
    begun: () => begun,
    keep: (key: string, value: unknown) => void kept.set(key, value),
    /** What the pages kept as `key`, or `first()` when they kept none. */
    last: <T>(key: string, first: () => T): T =>
      kept.has(key) ? (kept.get(key) as T) : first(),
    /** Hears `event`, and first the last one said with no page to hear it. */
    listen<T>(event: PlayerEvent, listener: (data: T) => void) {
      open.set(event, listener)
      if (waiting.has(event)) {
        const data = waiting.get(event) as T
        waiting.delete(event)
        listener(data)
      }
      return () => {
        if (open.get(event) === listener) open.delete(event)
      }
    },
  }
}

/** Whether she can come back to `screen` as it is. One on its way, or that
 * did not open, had its answer lost with the pages. A title a link opened is
 * whole, though the shelves under it are still on their way. */
export const comesBack = ({
  kind,
  film,
  search,
  pending,
}: {
  kind: string
  film?: unknown
  search?: unknown
  pending?: unknown
}) => kind !== 'start' && kind !== 'error' && (!pending || !!film || !!search)
