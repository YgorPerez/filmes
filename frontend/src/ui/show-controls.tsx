import { useId, useState, type ReactNode } from 'react'
import type { EpisodeSelection } from '@filmes/finder/screens'
import { flushSync } from 'react-dom'
import {
  caughtUpLabel,
  chooseEpisode,
  showAction,
  startOverLabel,
  type ShowProgressView,
} from '@filmes/finder/title-page'
import {
  useOpeningCheck,
  type FilmPlayerProps,
} from '@filmes/finder/web-player'
import { noteStart } from '@filmes/finder/start-intent'
import { Button } from './ds/button'
import { HEAD_COLUMN } from './ds/button-class'
import { cx } from './ds/cx'
import { PlayIcon } from './ds/icons'

/** Takes her to an episode's card, or to the one she is at (`data-hers`,
 * `season-previews.tsx`), or with none to the top of the seasons. */
function goToEpisodes(seasons: string, chosen?: string) {
  const section = document.querySelector<HTMLElement>(
    `[data-seasons="${CSS.escape(seasons)}"]`,
  )
  if (!section) return
  section.focus({ preventScroll: true })
  const episode =
    chosen ?? section.querySelector<HTMLElement>('[data-hers]')?.dataset.hers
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
  /** Assistir na TV (#4023), for the episode the main button plays. */
  tv?: (episode: T) => ReactNode,
) {
  const seasons = useId()
  const [selected, select] = useState<EpisodeSelection>()
  const selection: [typeof selected, (value: EpisodeSelection) => void] = [
    selected,
    (value) => {
      // Its player is not there yet to say when (#4326).
      noteStart({ episode: value.id })
      select(value)
    },
  ]
  const { play, caughtUp } = showAction(available, viewerProgress)
  useOpeningCheck(play && player(play.item), Boolean(selection[0]))
  const [recalls, setRecalls] = useState(0)
  function reveal(episode?: string) {
    open?.()
    goToEpisodes(seasons, episode)
  }
  /** Plays the episode in its card, and shows it. */
  function playIn(id: string, restart = false) {
    // Drawn first: its card may be of another season or range.
    flushSync(() =>
      selection[1]({
        id,
        restart: restart ? (selection[0]?.restart ?? 0) + 1 : undefined,
      }),
    )
    reveal(id)
  }
  return {
    seasons,
    selection,
    play: playIn,
    reveal,
    /** How many times she asked for her episode: each opens the season and the
     * range it is in, whatever she was browsing. */
    recalls,
    /** The episode the main button plays. */
    main: play?.item.episode,
    controls: available.length > 0 && (
      <div className={cx('flex flex-wrap items-center gap-2', HEAD_COLUMN)}>
        {play && (
          // The screen's one velvet until an episode is open: its row
          // then carries the play action (#2719, One Velvet Rule).
          <div className="flex grow flex-col gap-2">
            <Button
              variant={selection[0] ? 'secondary' : 'primary'}
              className="min-h-control-lg grow"
              onClick={() => {
                playIn(play.item.episode)
              }}
            >
              <PlayIcon />
              {play.label}
            </Button>
            {play.stopped && (
              <Button
                variant="secondary"
                onClick={() => playIn(play.item.episode, true)}
              >
                {startOverLabel}
              </Button>
            )}
          </div>
        )}
        {play && tv?.(play.item)}
        {caughtUp && <p className="text-body-m">{caughtUpLabel}</p>}
        <Button
          variant={play ? 'secondary' : 'primary'}
          className={play ? 'min-h-control-lg' : 'min-h-control-lg grow'}
          onClick={() => {
            // Drawn first, as above.
            flushSync(() => setRecalls((times) => times + 1))
            reveal()
          }}
        >
          {chooseEpisode}
        </Button>
      </div>
    ),
  }
}
