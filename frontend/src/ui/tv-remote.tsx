// The remote of a Casa's TVs in this browser (#3040), for
// `tv-remote-view.tsx` to draw. It loads when she opens it.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { remoteNow } from '@filmes/finder/remote-control'
import { usePlaybackRemote } from '@filmes/finder/use-playback-remote'
import { useRemoteTitle } from '@filmes/finder/use-remote-title'
import { readRemoteTitle } from '#/content/season-previews'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import { TvRemoteView } from './tv-remote-view'

// In the remote's chunk: the player reaches for a TV before it is the remote.
export { handing } from './handing'

const readTitle = (film: string) => readRemoteTitle({ data: film })

export default function TvRemote({
  close,
  connection,
  ...viewer
}: Viewer & {
  close: () => void
  /** One already open, on the TV she sent the film to (#3768). */
  connection?: BrowserLink
}) {
  const [{ link, keys, start }] = useState(
    () => connection ?? browserLink(viewer),
  )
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
