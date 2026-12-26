import { LIVE_CLOSE } from '@filmes/finder/live'
import { remoteKeys, RENEW_MS } from '@filmes/finder/remote-control'
import { BROWSER_WORDS, remoteLink } from '@filmes/finder/remote-link'

// This browser's connection to the TVs of a Casa (#3040): the remote's, and
// the player's while it sends the film to a TV (#3768).

export type Viewer = { household: string; person: string }

/** One WebSocket at a time: `open` leaves the one before. */
export function browserLink(viewer: Viewer) {
  let socket: WebSocket | undefined
  function close() {
    const old = socket
    socket = undefined
    old?.close()
  }
  const send = (message: object) => {
    if (socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify(message))
  }
  const link = remoteLink(
    {
      open(hello) {
        close()
        const next = new WebSocket('/api/tv/ao-vivo')
        socket = next
        next.onopen = () => send(hello)
        next.onmessage = ({ data }) => {
          if (socket === next)
            link.receive(
              JSON.parse(String(data)) as Parameters<typeof link.receive>[0],
            )
        }
        next.onclose = ({ code }) => {
          if (socket !== next) return
          socket = undefined
          link.receive({
            type: 'closed',
            revoked: code === LIVE_CLOSE.revoked,
            forgotten: code === LIVE_CLOSE.forgotten,
            taken: code === LIVE_CLOSE.taken,
          })
        }
      },
      send,
      close,
    },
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
  return {
    link,
    keys,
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
      link.follow(viewer)
      return () => {
        listed()
        link.leave()
      }
    },
  }
}
export type BrowserLink = ReturnType<typeof browserLink>
