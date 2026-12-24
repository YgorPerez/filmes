import type { RemoteInput, RemoteKey } from './live.ts'
import type { RemoteLinkState } from './remote-link.ts'
import type { TvKey, WholeTvState } from './whole-tv.ts'

// Which way a touch on the phone's remote takes to the TV (#3145), decided
// here and nowhere else: Finder's own connection while Finder is on the TV's
// screen, and Google's outside it.

/** `finder` whenever the TV says Finder is open there; `google` when it is
 * not and the TV answers on this network. With none, no key leaves. */
export function tvPath(
  { tv, lost }: Pick<RemoteLinkState, 'tv' | 'lost'>,
  whole: Pick<WholeTvState, 'tv' | 'state' | 'on'>,
): 'finder' | 'google' | undefined {
  if (tv) return 'finder'
  if (lost && whole.tv === lost.id && whole.state === 'ready' && whole.on)
    return 'google'
}

const ARROWS = new Set<RemoteKey>(['up', 'down', 'left', 'right'])
const VOLUME = {
  up: 'volume-up',
  down: 'volume-down',
  mute: 'volume-mute',
} as const

/** Sends each touch by one way. A press ends on the way it began: when Finder
 * opens or closes under a held key, the other way never hears of it. */
export function tvRoute({
  path,
  finder,
  google,
  repeat,
  lost,
}: {
  path: () => ReturnType<typeof tvPath>
  finder: (frame: RemoteInput) => void
  /** One whole press: Google's way holds no key on the TV. */
  google: (key: TvKey) => void
  /** Runs it at the pace of a held arrow; what it gives back stops it. */
  repeat: (run: () => void) => () => void
  /** A touch found no way to the TV. */
  lost: () => void
}) {
  let held:
    | { key: RemoteKey; way: ReturnType<typeof tvPath>; stop?: () => void }
    | undefined

  function press(key: RemoteKey) {
    const way = path()
    held = { key, way }
    if (!way) return lost()
    if (way === 'finder') return finder({ type: 'key', key, action: 'down' })
    google(key)
    if (!ARROWS.has(key)) return
    const stop = repeat(() => {
      if (path() === 'google') google(key)
      else stop()
    })
    held.stop = stop
  }
  function keyFrame(frame: Extract<RemoteInput, { type: 'key' }>) {
    const same = held?.key === frame.key
    if (frame.action === 'down' && !same) {
      held?.stop?.()
      return press(frame.key)
    }
    // Said again while held, or let go.
    if (same && held?.way === 'finder' && path() === 'finder') finder(frame)
    if (frame.action === 'up' && same) {
      held?.stop?.()
      held = undefined
    }
  }
  return (frame: RemoteInput) => {
    if (frame.type === 'key') return keyFrame(frame)
    const way = path()
    if (way === 'finder') finder(frame)
    else if (way === 'google' && frame.type === 'volume')
      google(VOLUME[frame.do])
    else lost()
  }
}
