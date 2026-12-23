// This phone's connection to the TVs that remember it (#3035), over the
// native socket.
import { useEffect, useSyncExternalStore } from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'
import { device } from './app-device'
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

/** Follows her TVs while the caller is on the screen. */
export function useTvLink(household: string, person: string) {
  useEffect(() => {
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
  return useSyncExternalStore(tvLink.subscribe, tvLink.state)
}
