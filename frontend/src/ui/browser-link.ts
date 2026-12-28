import { reportFailure } from '@filmes/finder/failure-report'
import { LIVE_CLOSE } from '@filmes/finder/live'
import { remoteKeys, RENEW_MS } from '@filmes/finder/remote-control'
import { BROWSER_WORDS, remoteLink } from '@filmes/finder/remote-link'

// This browser's connection to the TVs of a Casa (#3040): the remote's, and
// the player's while it sends the film to a TV (#3768).

export type Viewer = { household: string; person: string }

type Wire = Parameters<typeof remoteLink>[0]
export type Receive = ReturnType<typeof remoteLink>['receive']

/** One WebSocket at a time: `open` leaves the one before. */
function browserWire(receive: Receive): Wire {
  let socket: WebSocket | undefined
  let refused = false
  /** None when the browser refuses it, which is told once. */
  function opening() {
    try {
      // An older browser takes no address without its protocol and host.
      const { origin } = location
      return new WebSocket(origin.replace(/^http/, 'ws') + '/api/tv/ao-vivo')
    } catch (error) {
      if (!refused) reportFailure({ operation: 'action', error })
      refused = true
    }
  }
  function close() {
    const old = socket
    socket = undefined
    old?.close()
  }
  const send = (message: object) => {
    if (socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify(message))
  }
  return {
    open(hello) {
      close()
      const next = opening()
      // As one that fell: it is tried again later.
      if (!next) return receive({ type: 'closed' })
      socket = next
      next.onopen = () => send(hello)
      next.onmessage = ({ data }) => {
        if (socket === next)
          receive(JSON.parse(String(data)) as Parameters<Receive>[0])
      }
      next.onclose = ({ code }) => {
        if (socket !== next) return
        socket = undefined
        receive({
          type: 'closed',
          revoked: code === LIVE_CLOSE.revoked,
          forgotten: code === LIVE_CLOSE.forgotten,
          taken: code === LIVE_CLOSE.taken,
        })
      }
    },
    send,
    close,
  }
}

/** `wire`: what it talks through, the site's WebSocket unless another is given
 * (`cast-link.ts`). */
export function browserLink(
  viewer: Viewer,
  wire: (receive: Receive) => Wire = browserWire,
) {
  const link: ReturnType<typeof remoteLink> = remoteLink(
    wire((frame) => link.receive(frame)),
    (run, ms) => {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    },
    BROWSER_WORDS,
  )
  const keys = remoteKeys(link.send, (run) => {
    const timer = setInterval(run, RENEW_MS)
    return () => clearInterval(timer)
  })
  /** What shows it, a remote or the page that offers the TVs (#4023), and a title on its way from the TV to a player
   * here (#3767), which goes on with it. */
  let shown = 0
  let held = false
  /** Follows the TVs for as long as something here needs them. */
  function watch() {
    link.follow(viewer)
    shown += 1
    return () => {
      shown -= 1
      if (!held && !shown) link.leave()
    }
  }
  return {
    /** Hears that there is nothing more to control: a Cast session ends for
     * good (#4029), and a TV of the Casa comes back. */
    ends: undefined as
      | ((this: void, hear: () => void) => () => void)
      | undefined,
    viewer,
    link,
    keys,
    watch,
    hold(on: boolean) {
      held = on
      // The remote may be on its way back to the player's place.
      if (!on)
        setTimeout(() => {
          if (!held && !shown) link.leave()
        }, 1000)
    },
    /** Follows the TVs while the remote is open, and takes the only one there
     * is, as the phone's bar does. */
    start: () => {
      const listed = link.subscribe(() => {
        const { tv, tvs } = link.state()
        if (!tvs) return
        listed()
        const [only, ...others] = tvs
        if (only && !tv && others.length === 0) link.control(only.id)
      })
      const rest = watch()
      return () => {
        listed()
        rest()
      }
    },
  }
}
export type BrowserLink = ReturnType<typeof browserLink>
