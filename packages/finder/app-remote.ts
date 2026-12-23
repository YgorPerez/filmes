// This phone's connection to the TVs that remember it (#3035), over the
// native socket.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'
import { device } from './app-device'
import { liveController, type RemoteFrame } from './live'
import { remoteLink } from './remote-link'

const send = (action: string) => (message: object) =>
  device.control(action, JSON.stringify(message))

export const tvLink = remoteLink(
  {
    open: send('open'),
    send: send('send'),
    close: () => device.control('close', ''),
  },
  (run, ms) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
)

/** Spends the code of a TV's QR, however it was read: one scan connects. */
export const claimRemote = tvLink.claim

/** What this phone knows of her TVs and of the one it controls. */
export const useTvLink = () =>
  useSyncExternalStore(tvLink.subscribe, tvLink.state)

/** Follows her TVs while she is in, whatever page she is on (#3036): the
 * remote covers her tabs, and leaving them would let go of the TV. */
export function useFollowTvs(household?: string, person?: string) {
  useEffect(() => {
    if (household === undefined || person === undefined) return
    const frames = DeviceEventEmitter.addListener(
      'FinderControl',
      (data: string) =>
        tvLink.receive(
          JSON.parse(data) as Parameters<typeof tvLink.receive>[0],
        ),
    )
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') tvLink.resume()
      else if (state === 'background') tvLink.pause()
    })
    tvLink.follow({ household, person })
    return () => {
      frames.remove()
      app.remove()
      tvLink.leave()
    }
  }, [household, person])
}

/** What the TV plays, with one use for each report it sends. */
export function usePlaybackRemote(frame?: RemoteFrame) {
  const [remote] = useState(() => liveController(tvLink.send))
  useEffect(() => {
    if (frame) remote.receive(frame)
  }, [frame, remote])
  return remote
}
