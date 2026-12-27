// A series' buttons and, once a TV has one of its episodes (#4023), the
// remote under them: the page has one place for it, whichever episode went.
import type { FilmPage } from '@filmes/engine'
import type { TvTitle } from '@filmes/finder/live'
import { use, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { RemoteInPlace } from './film-watch'
import { playEpisode } from './from-tv'
import { TvSends } from './send-to-tv'
import type { useShowControls } from './show-controls'

export function ShowOnTv({
  page,
  show,
}: {
  page: FilmPage
  show: Pick<ReturnType<typeof useShowControls>, 'controls' | 'play' | 'reveal'>
}) {
  const root = useRef<HTMLDivElement>(null)
  const { remote, setRemote } = use(TvSends) ?? {}
  // An episode that played here stops: the TV has one.
  useEffect(() => {
    if (!remote) return
    for (const video of document.querySelectorAll<HTMLVideoElement>(
      '[data-playing] video',
    ))
      video.pause()
  }, [remote])
  /** Ver aqui (#3767), in the card of the episode. */
  function here({ film, episodeId }: TvTitle) {
    if (film !== page.id || !episodeId) return false
    setRemote?.()
    if (playEpisode(episodeId)) show.reveal(episodeId)
    else show.play(episodeId)
    return true
  }
  return (
    <div ref={root} className="contents">
      {show.controls}
      {remote && (
        <RemoteInPlace
          {...remote.viewer}
          below={false}
          connection={remote}
          here={here}
          close={() => {
            flushSync(() => setRemote?.())
            // Fechar was under the focus: the play button takes it.
            root.current?.querySelector('button')?.focus()
          }}
        />
      )}
    </div>
  )
}
