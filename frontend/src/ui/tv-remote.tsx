// The remote of a Casa's TVs in this browser (#3040), for
// `tv-remote-view.tsx` to draw. It loads when she opens it.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { remoteNow } from '@filmes/finder/remote-control'
import { usePlaybackRemote } from '@filmes/finder/use-playback-remote'
import { useRemoteTitle } from '@filmes/finder/use-remote-title'
import { readTitleBundle } from '#/content/film-page'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import { TvRemoteView } from './tv-remote-view'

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
