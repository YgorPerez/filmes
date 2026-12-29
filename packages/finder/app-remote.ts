// This phone's connection to the TVs that remember it (#3035), over the
// native socket.
import { useEffect, useEffectEvent, useSyncExternalStore } from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'
import { device, openChrome, openWeb } from './app-device'
import { type ShelfScreen } from './app-screens'
import { askedNow, startOrResume } from './app-start-intent'
import { type SentTitle } from './live'
import { tvOpener } from './open-tv'
import { playerToTv, type PlayerAsks } from './player-to-tv'
import { ask } from './question'
import { remoteLink } from './remote-link'
import { wholeTv, type WholeTvFrame } from './whole-tv'
import { toast } from './toast'
import { titleSender } from './send-title'
import { TV_GUIDE_PATH } from './tv-guide'
import { tvPath, tvRoute } from './tv-path'
import { titleFromPhone, watchOnTv } from './watch-on-tv'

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

const missed = () => toast('A TV não recebeu o último toque.')

/** The remote of the whole TV (#3145), outside Finder. */
export const wholeLink = wholeTv(
  (action, body) => device.wholeTv(action, JSON.stringify(body)),
  missed,
)

/** Ver na TV on a TV with Finder closed (#4924). */
const opener = tvOpener(tvLink, (action, body) =>
  device.wholeTv(action, JSON.stringify(body)),
)

export const useWholeTv = () =>
  useSyncExternalStore(wholeLink.subscribe, wholeLink.state)

/** Sends a touch the one way that reaches the TV now. */
export const sendToTv = tvRoute({
  path: () => tvPath(tvLink.state(), wholeLink.state()),
  finder: tvLink.send,
  google: wholeLink.press,
  // As a TV's own remote repeats: a pause, then steps.
  repeat: (run) => {
    let timer = setTimeout(function step() {
      timer = setTimeout(step, 120)
      run()
    }, 450)
    return () => clearTimeout(timer)
  },
  lost: missed,
})

/** Connects to the TV of the remote for as long as the remote is on the
 * screen, whether Finder is open there or not: that is what lets it change
 * its way without a tap. */
export function useWholeTvOpen(tv?: string) {
  useEffect(() => {
    const frames = DeviceEventEmitter.addListener(
      'FinderWholeTv',
      (data: string) => wholeLink.receive(JSON.parse(data) as WholeTvFrame),
    )
    wholeLink.load()
    return () => {
      frames.remove()
      wholeLink.cancel()
    }
  }, [])
  useEffect(() => {
    wholeLink.follow(AppState.currentState === 'background' ? undefined : tv)
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') wholeLink.follow(tv)
      // Reading the code on the TV leaves the app open; anything else lets go.
      else if (state === 'background') wholeLink.follow(undefined)
    })
    return () => {
      app.remove()
      wholeLink.follow(undefined)
    }
  }, [tv])
}

/** Spends the code of a TV's QR, however it was read: one scan connects. */
export const claimRemote = tvLink.claim

/** What this phone knows of her TVs and of the one it controls. */
export const useTvLink = () =>
  useSyncExternalStore(tvLink.subscribe, tvLink.state)

/** Assistir na TV (#3037), from a title's page. */
export const playOnTv = watchOnTv(tvLink, { ask, say: toast })

/** The remote is what she sees once a title the site sent is on the TV. */
let openRemote = () => {}

/** The TVs a title may go to (#4937), open or not, over the app's pages. */
export const sender = titleSender(tvLink, playOnTv, opener, {
  list: () => device.wholeTv('list', '{}'),
  accepted: (direct) => (direct ? openRemote() : toast('Abrindo na TV.')),
  chrome: openChrome,
  after: (run, ms) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
})

/** Ver na TV (#3768), from the player over these pages. `openRemote`: the
 * film goes on there, and the remote is what she sees as the player closes. */
export function usePlayerToTv(remote: () => void) {
  const accepted = useEffectEvent(remote)
  useEffect(() => {
    if (device.television) return
    openRemote = () => accepted()
    const player = playerToTv(tvLink, playOnTv, opener, {
      tell: send('hand'),
      accepted: () => accepted(),
      guide: () => openWeb(TV_GUIDE_PATH),
      chrome: openChrome,
      hidden: () => AppState.currentState === 'background',
    })
    const frames = DeviceEventEmitter.addListener(
      'FinderHandToTv',
      (data: string) => player.receive(JSON.parse(data) as PlayerAsks),
    )
    const near = DeviceEventEmitter.addListener(
      'FinderWholeTv',
      (data: string) => {
        const frame = JSON.parse(data) as WholeTvFrame
        opener.receive(frame)
        sender.receive(frame)
      },
    )
    return () => {
      frames.remove()
      near.remove()
      player.end()
    }
  }, [])
}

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
    // The phone's clock is another one: it counts from when the title came.
    if (viewing)
      play(
        JSON.stringify(askedNow(viewing, startOrResume(title.position))),
        answer === 'opening',
      )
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
  // After the listener above: a title that waited for this comes at once
  // (#4924).
  const chosen = shell !== undefined
  useEffect(() => {
    if (!device.television) return
    device.control('chosen', chosen ? 'yes' : '')
  }, [chosen])
}

/** Follows her TVs while she is in, whatever page she is on (#3036): the
 * remote covers her tabs, and leaving them would let go of the TV. */
export function useFollowTvs(household?: string, person?: string) {
  useEffect(() => {
    if (household === undefined || person === undefined) return
    const frames = DeviceEventEmitter.addListener(
      'FinderControl',
      (data: string) => {
        const frame = JSON.parse(data) as Parameters<typeof tvLink.receive>[0]
        // Removed on the TV, the phone keeps no other way into it (#3145).
        const { tv } = tvLink.state()
        if (tv && frame.type === 'closed' && frame.forgotten)
          wholeLink.forget(tv.id)
        tvLink.receive(frame)
      },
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
