// This browser's connection to the TVs of a Casa (#3040), for
// `tv-remote-view.tsx` to draw. It loads when she opens the remote.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { LIVE_CLOSE } from '@filmes/finder/live'
import { remoteKeys, remoteNow, RENEW_MS } from '@filmes/finder/remote-control'
import { BROWSER_WORDS, remoteLink } from '@filmes/finder/remote-link'
import { usePlaybackRemote } from '@filmes/finder/use-playback-remote'
import { useRemoteTitle } from '@filmes/finder/use-remote-title'
import { readTitleBundle } from '#/content/film-page'
import { TvRemoteView } from './tv-remote-view'

type Viewer = { household: string; person: string }

/** One WebSocket at a time: `open` leaves the one before. */
function browserLink(viewer: Viewer) {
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

/** The title as this browser reads its page, and its episodes' names. */
async function readTitle(id: string) {
  const { page } = await readTitleBundle({ data: { id } })
  if (page === null || page === 'unknown') return
  return {
    title: page.title,
    picture: page.details?.backdrop,
    episodes: page.seasons?.flatMap(({ episodes }) => episodes),
  }
}

export default function TvRemote({
  close,
  ...viewer
}: Viewer & { close: () => void }) {
  const [{ link, keys, start }] = useState(() => browserLink(viewer))
  useEffect(start, [start])
  const state = useSyncExternalStore(link.subscribe, link.state, link.state)
  const playback = usePlaybackRemote(link.send, state.frame)
  const { playing } = remoteNow(state.screen, state.frame)
  const title = useRemoteTitle(playing, readTitle)
  return (
    <TvRemoteView
      {...state}
      title={title}
      playback={playback}
      ask={link.send}
      keys={keys}
      volume={(change) => link.send({ type: 'volume', do: change })}
      write={(value) => link.send({ type: 'text', value })}
      submit={() => link.send({ type: 'submit' })}
      control={link.control}
      claim={link.claim}
      leave={() => link.release()}
      close={close}
    />
  )
}
