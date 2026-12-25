import { useId, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  caughtUpLabel,
  chooseEpisode,
  showAction,
  type ShowProgressView,
} from '@filmes/finder/title-page'
import {
  useOpeningCheck,
  type FilmPlayerProps,
} from '@filmes/finder/web-player'
import { Button } from './ds/button'
import { HEAD_COLUMN } from './ds/button-class'
import { cx } from './ds/cx'
import { PlayIcon } from './ds/icons'

/** Takes her to an episode's card, or to the top of the seasons when there is
 * none. */
function goToEpisodes(seasons: string, episode?: string) {
  const section = document.querySelector<HTMLElement>(
    `[data-seasons="${CSS.escape(seasons)}"]`,
  )
  if (!section) return
  section.focus({ preventScroll: true })
  const row = episode && section.querySelector(`[id="${CSS.escape(episode)}"]`)
  const target = row || section
  target.scrollIntoView({ block: 'start' })
}

/** The header and the episode rows share a single player selection. */
export function useShowControls<
  T extends { episode: string; code: string | null },
>(
  available: readonly T[],
  /** What the player of an episode gets. */
  player: (episode: T) => FilmPlayerProps | undefined,
  viewerProgress?: ShowProgressView,
  /** Opens the part of the page the episodes are in. */
  open?: () => void,
) {
  const seasons = useId()
  const selection = useState<{ id: string; household?: string }>()
  const { play, caughtUp } = showAction(available, viewerProgress)
  useOpeningCheck(play && player(play.item), Boolean(selection[0]))
  function reveal(episode?: string) {
    open?.()
    goToEpisodes(seasons, episode)
  }
  return {
    seasons,
    selection,
    /** The episode the main button plays. */
    main: play?.item.episode,
    controls: available.length > 0 && (
      <div className={cx('flex flex-wrap items-center gap-2', HEAD_COLUMN)}>
        {play && (
          // The screen's one velvet until an episode is open: its row
          // then carries the play action (#2719, One Velvet Rule).
          <Button
            variant={selection[0] ? 'secondary' : 'primary'}
            className="min-h-control-lg grow"
            onClick={() => {
              // Drawn first: its card may be of another season or range.
              flushSync(() => selection[1]({ id: play.item.episode }))
              reveal(play.item.episode)
            }}
          >
            <PlayIcon />
            {play.label}
          </Button>
        )}
        {caughtUp && <p className="text-body-m">{caughtUpLabel}</p>}
        <Button
          variant={play ? 'secondary' : 'primary'}
          className={play ? 'min-h-control-lg' : 'min-h-control-lg grow'}
          onClick={() => reveal()}
        >
          {chooseEpisode}
        </Button>
      </div>
    ),
  }
}
