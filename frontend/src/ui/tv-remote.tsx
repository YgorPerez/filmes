// The remote of a Casa's TVs in this browser (#3040), for
// `tv-remote-view.tsx` to draw. It loads when she opens it.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from '@tanstack/react-router'
import { motorTvs } from '@filmes/finder/motor-tvs'
import type { RemoteTv } from '@filmes/finder/remote-link'
import type { TvTitle } from '@filmes/finder/live'
import { noteStart } from '@filmes/finder/start-intent'
import { remoteNow } from '@filmes/finder/remote-control'
import { usePlaybackRemote } from '@filmes/finder/use-playback-remote'
import { useRemoteTitle } from '@filmes/finder/use-remote-title'
import { readRemoteTitle } from '#/content/season-previews'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import { bring } from './from-tv'
import { metMotor } from './tv-list'
import { TvRemoteView } from './tv-remote-view'

// In the remote's chunk: the player reaches for a TV before it is the remote.
export { handing } from './handing'
export { casting } from './cast-link'

const readTitle = (film: string) => readRemoteTitle({ data: film })

/** The TVs this computer opens Finder on (#4937), and how to undo one; none
 * where no Motor was found before. */
function useOpensHere(household: string) {
  const [tvs, setTvs] = useState<readonly RemoteTv[]>([])
  const motor = useRef<ReturnType<typeof motorTvs>>(undefined)
  useEffect(() => {
    if (!metMotor()) return
    const mine = motorTvs(
      household,
      (frame) => {
        if (frame.type === 'setups') setTvs(frame.tvs)
        // The Motor closed: there is nothing to undo from here now.
        else if (frame.type === 'nearby' && frame.trouble) setTvs([])
      },
      { met: metMotor },
    )
    motor.current = mine
    mine.act('setups', {})
    return () => mine.close()
  }, [household])
  return {
    tvs,
    forget: (tv: string) => motor.current?.act('forget', { tv }),
  }
}

export default function TvRemote({
  close,
  connection,
  here,
  ...viewer
}: Viewer & {
  close: () => void
  /** One already open, on the TV she sent the film to (#3768). */
  connection?: BrowserLink
  /** Ver aqui (#3767) in the page that has the remote: whether the title is
   * its own, and plays there. */
  here?: (title: TvTitle) => boolean
}) {
  const [mine] = useState(() => connection ?? browserLink(viewer))
  const { link, keys, start } = mine
  const router = useRouter()
  useEffect(start, [start])
  const state = useSyncExternalStore(link.subscribe, link.state, link.state)
  const opensHere = useOpensHere(viewer.household)
  const playback = usePlaybackRemote(link.send, state.frame)
  const { playing, loading } = remoteNow(state.screen, state.frame)
  const title = useRemoteTitle(playing ?? loading, readTitle)
  function watchHere(title: TvTitle) {
    const { film, episodeId } = title
    bring(mine, title)
    if (here?.(title)) return
    const href = episodeId
      ? `/serie/${film}#${episodeId}`
      : `/filme/${film}#continuar`
    const [page] = href.split('#')
    noteStart({ page, episode: episodeId }, 'resume')
    const there = router.navigate({ href })
    // Nothing on a film's page is called `#continuar`, so it would keep the
    // scroll of this one, and the player could open out of sight.
    if (!episodeId) void there.then(() => scrollTo(0, 0))
  }
  return (
    <TvRemoteView
      {...state}
      title={title}
      opensHere={opensHere}
      playback={playback}
      ask={link.send}
      keys={keys}
      volume={(change) => link.send({ type: 'volume', do: change })}
      write={(value) => link.send({ type: 'text', value })}
      submit={() => link.send({ type: 'submit' })}
      choose={(value) => link.send({ type: 'choose', value })}
      again={({ film, episodeId, season, episode }) =>
        link.send({
          type: 'title',
          chooser: viewer.person,
          film,
          ...(episodeId && { episodeId, season, episode }),
        })
      }
      control={link.control}
      claim={link.claim}
      leave={() => link.release()}
      watchHere={watchHere}
      close={close}
    />
  )
}
