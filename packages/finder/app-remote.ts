// This phone's connection to the TVs that remember it (#3035), over the
// native socket.
import {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'
import { device } from './app-device'
import { type ShelfScreen } from './app-screens'
import { liveController, type RemoteFrame, type SentTitle } from './live'
import { ask } from './question'
import { remoteLink } from './remote-link'
import { toast } from './toast'
import { titleFromPhone, tvBar, watchOnTv } from './watch-on-tv'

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

/** Assistir na TV (#3037), from a title's page. */
export const playOnTv = watchOnTv(tvLink, { ask, say: toast })

/** Whether Finder is open on a TV that remembers this phone. */
export const useTvOpen = () =>
  useSyncExternalStore(tvLink.subscribe, () => !!tvBar(tvLink.state()))

/** Says what the TV told this phone when the remote is not on the screen to
 * show it: that it was removed, or that its access ended. */
export function useTvNotice(shown: boolean) {
  const notice = useSyncExternalStore(
    tvLink.subscribe,
    () => tvLink.state().notice,
  )
  // Only what is new: closing the remote repeats nothing.
  const tell = useEffectEvent((words: string) => {
    if (!shown) toast(words)
  })
  useEffect(() => {
    if (notice) tell(notice)
  }, [notice])
}

/** On the TV: opens what a phone sends with nothing playing (#3037). `own`:
 * it plays for who is chosen here; for anyone else the player asks first. */
export function useTitlesFromPhones(
  shell: ShelfScreen | undefined,
  play: (body: string, own: boolean) => void,
) {
  const receive = useEffectEvent((title: SentTitle) => {
    const { answer, viewing } = titleFromPhone(title, shell)
    const { controller } = title
    send('send')({ type: 'title', controller, answer })
    if (viewing) play(JSON.stringify(viewing), answer === 'opening')
  })
  useEffect(() => {
    if (!device.television) return
    const frames = DeviceEventEmitter.addListener(
      'FinderControl',
      (data: string) => {
        const frame = JSON.parse(data) as { type: string }
        if (frame.type === 'title') receive(frame as SentTitle)
      },
    )
    return () => frames.remove()
  }, [])
}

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
