import { useEffect, useRef, useState } from 'react'
import type { RemoteFrame, TvScreen } from './live'
import {
  chooseFace,
  FIRST_FACES,
  followTv,
  remoteNow,
  shownFace,
  type remoteKeys,
} from './remote-control'

/** The remote's face (#3764), and the way to the other one. A held key is
 * let go as the face changes: its button may be gone. */
export function useRemoteFace(
  keys: Pick<ReturnType<typeof remoteKeys>, 'release'>,
  screen?: TvScreen,
  frame?: RemoteFrame,
) {
  const [kept, setFaces] = useState(FIRST_FACES)
  const faces = followTv(kept, screen, frame)
  if (faces !== kept) setFaces(faces)
  const now = remoteNow(screen, frame)
  const face = shownFace(faces, now)
  const drawn = useRef(face)
  useEffect(() => {
    if (drawn.current === face) return
    drawn.current = face
    keys.release()
  }, [face, keys])
  return {
    ...now,
    face,
    change: () => setFaces((last) => chooseFace(last, now)),
  }
}
