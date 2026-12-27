import { useEffect, useState } from 'react'
import { reached, type AskedPlace } from './seek-drag'

/** After this with no report from there, the bar shows where the TV is. */
const WAIT_MS = 3000

type Film = { position: number; seek: (to: number) => void }

/** The place a remote's bar shows: where she let go, from then until the TV
 * reports it. */
export function useAskedPlace({ position, seek }: Film): Film {
  const [asked, ask] = useState<AskedPlace>()
  if (asked && reached(asked, position)) ask(undefined)
  useEffect(() => {
    if (!asked) return
    const late = setTimeout(() => ask(undefined), WAIT_MS)
    return () => clearTimeout(late)
  }, [asked])
  return {
    position: asked?.to ?? position,
    seek(to) {
      ask({ to, from: position })
      seek(to)
    },
  }
}
