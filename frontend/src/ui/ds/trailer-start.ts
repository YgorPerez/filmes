import { trailerStart, type TrailerDevice } from '@filmes/finder/home'
import { useSyncExternalStore } from 'react'

// Whether a trailer plays by itself on this screen (#2971, map #2937, D6), for Início's hero and a title's page.

/** The device, read after hydration: the server renders no trailer. */
function readDevice(): TrailerDevice {
  const nav = navigator as Navigator & {
    deviceMemory?: number
    connection?: { saveData?: boolean }
  }
  return {
    memory: nav.deviceMemory,
    saveData: nav.connection?.saveData === true,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  }
}
let device: TrailerDevice | null = null
const once = () => () => {}
const snapshot = () => (device ??= readDevice())

/** Neither a phone upright nor one on its side: only there does a trailer
 * play, or its code load (D6). */
const ROOMY = '(min-width: 600px) and (min-height: 480px)'
/** A title's page as wide as its still fills the band: 58rem. */
export const WIDE = '(min-width: 928px) and (min-height: 480px)'

/** How the trailer starts here, on a screen with `room` for it; never before
 * the device is read. */
export function useTrailerStart(
  trailer: string | null | undefined,
  fixed?: TrailerDevice,
  room = ROOMY,
) {
  const read = useSyncExternalStore(once, snapshot, () => null)
  const roomy = useSyncExternalStore(
    (changed) => {
      const query = matchMedia(room)
      query.addEventListener('change', changed)
      return () => query.removeEventListener('change', changed)
    },
    () => matchMedia(room).matches,
    () => false,
  )
  const device = fixed ?? read
  return roomy && device ? trailerStart(trailer, device) : 'never'
}
