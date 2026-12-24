import { useEffect, useState } from 'react'
import { liveController, type RemoteFrame } from './live'

/** What the TV plays, with one use for each report it sends. */
export function usePlaybackRemote(
  send: (frame: object) => void,
  frame?: RemoteFrame,
) {
  const [remote] = useState(() => liveController(send))
  useEffect(() => {
    if (frame) remote.receive(frame)
  }, [frame, remote])
  return remote
}
