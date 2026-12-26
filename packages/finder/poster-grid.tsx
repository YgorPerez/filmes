// The size of Explorar's posters, which this device keeps (#2942).
import { useCallback, useEffect, useState } from 'react'
import { network } from './app-device'
import {
  DEFAULT_POSTER_SIZE,
  posterSizeOf,
  type PosterSize,
} from './poster-size'

/** Beside each person's filters, in a slot no person has. */
const KEY = 'posters'

/** The size on this device, and how it changes. A device that cannot keep it
 * has it until the app closes. */
export function useKeptPosterSize() {
  const [size, setSize] = useState<PosterSize>(DEFAULT_POSTER_SIZE)
  useEffect(() => {
    void network('catalogo-local', { key: KEY }).then(
      (kept: { size?: unknown } | null) =>
        // One she chose meanwhile stays.
        setSize((now) =>
          now === DEFAULT_POSTER_SIZE ? posterSizeOf(kept?.size) : now,
        ),
      () => undefined,
    )
  }, [])
  const choose = useCallback((next: PosterSize) => {
    setSize(next)
    void network('catalogo-local', { key: KEY, memory: { size: next } }).catch(
      () => undefined,
    )
  }, [])
  return { size, choose }
}
