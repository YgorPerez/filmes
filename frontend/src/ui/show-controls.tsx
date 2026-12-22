import { useId, useState } from 'react'
import {
  caughtUpLabel,
  chooseEpisode,
  showAction,
  type ShowProgressView,
} from '@filmes/finder/title-page'
import { Button } from './ds/button'
import { PlayIcon } from './ds/icons'

/** The header and the episode rows share a single player selection. */
export function useShowControls(
  available: readonly { episode: string; code: string | null }[],
  viewerProgress?: ShowProgressView,
) {
  const seasons = useId()
  const selection = useState<{ id: string; household?: string }>()
  const { play, caughtUp } = showAction(available, viewerProgress)
  function reveal(episode?: string) {
    const section = document.querySelector<HTMLElement>(
      `[data-seasons="${CSS.escape(seasons)}"]`,
    )
    if (!section) return
    section.focus({ preventScroll: true })
    const row =
      episode && section.querySelector(`[id="${CSS.escape(episode)}"]`)
    const target = row || section
    target.scrollIntoView({ block: 'start' })
  }
  return {
    seasons,
    selection,
    controls: available.length > 0 && (
      <div className="flex flex-wrap items-center gap-2">
        {play && (
          // The screen's one velvet until an episode is open: its row
          // then carries the play action (#2719, One Velvet Rule).
          <Button
            variant={selection[0] ? 'secondary' : 'primary'}
            onClick={() => {
              selection[1]({ id: play.item.episode })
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
          onClick={() => reveal()}
        >
          {chooseEpisode}
        </Button>
      </div>
    ),
  }
}
