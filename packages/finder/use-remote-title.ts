import { useEffect, useState } from 'react'
import type { Playback } from './live'
import type { RemoteTitle } from './remote-control'

/** Reads what the TV plays the way this device reads a title's page (#3764):
 * the TV says only its id. None until it comes, or for a title this profile
 * may not see: the controls work without it. */
export function useRemoteTitle(
  playing: Pick<Playback, 'film'> | undefined,
  /** The same function on every draw. */
  read: (film: string) => Promise<RemoteTitle | undefined>,
) {
  const film = playing?.film
  const [known, setKnown] = useState<{ film: string; title?: RemoteTitle }>()
  useEffect(() => {
    if (film === undefined) return
    let left = false
    read(film).then(
      (title) => {
        if (!left) setKnown({ film, title })
      },
      () => {
        // A title this profile may not see, or no network, which the remote
        // shows by itself: its controls need neither the name nor the picture.
      },
    )
    return () => {
      left = true
    }
  }, [film, read])
  return known?.film === film ? known?.title : undefined
}
