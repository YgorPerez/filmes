import {
  type FilmPlayerProps,
  type Source,
  type usePlayer,
} from '@filmes/finder/web-player'
import type { CutPlay } from '@filmes/finder/cut-game'
import { OTHER_LANGUAGE } from '@filmes/finder/playback-recovery'
import { LoadingScreen } from './finder-player-panel'
import { frameClass, reveal, tap } from './player-frame'
import { episodeLine } from './player-loading'

// What the player shows from the tap to the first frame (#3237), apart from the player: this small chunk is there while
// the player's own arrives. The player draws the same screen in the same frame, so one takes the place of the other.

/** Acertar o corte of the wait that is on. It lives in `FilmPlayer`, above
 * every tree that draws a loading screen: this chunk's, the search's and
 * each source's. The game goes on from one to the next, and ends with the
 * first frame, or with the player (a failure, a cancel). */
export type Wait = { cut?: CutPlay; setCut: (cut?: CutPlay) => void }

function RecoveryActions({ player }: { player: ReturnType<typeof usePlayer> }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
      <button
        className={tap + ' px-4 py-2'}
        type="button"
        onClick={() => player.stopRecovery(false)}
      >
        Cancelar
      </button>
      {player.watchAnotherLanguage && (
        <button
          type="button"
          className={tap + ' px-4 py-2'}
          onClick={player.watchAnotherLanguage}
        >
          {OTHER_LANGUAGE}
        </button>
      )}
      {!player.selectedSource && (player.source?.sources.length ?? 0) > 1 && (
        <button
          type="button"
          className={tap + ' px-4 py-2'}
          onClick={() => player.stopRecovery(true)}
        >
          Escolher fonte
        </button>
      )}
    </div>
  )
}

/** The loading screen at `status`, with the ways out of a recovery. */
export function PlayerLoading({
  local,
  status,
  details,
  episode,
  player,
  wait,
}: {
  player: ReturnType<typeof usePlayer>
  wait: Wait
  episode?: FilmPlayerProps['episode']
  local?: boolean
  status: string
  details?: FilmPlayerProps['details']
}) {
  return (
    <LoadingScreen
      local={local}
      title={episodeLine({ details, episode }) ?? details?.title}
      backdrop={details?.backdrop}
      cut={wait.cut}
      onCut={wait.setCut}
      step={status}
    >
      {player.recovering && <RecoveryActions player={player} />}
    </LoadingScreen>
  )
}

/** The player's frame with nothing in it yet: the server is still looking
 * for a source, or the player's chunk is on its way. */
export function Searching({
  source,
  player,
  wait,
  details,
  episode,
}: Omit<Parameters<typeof PlayerLoading>[0], 'status' | 'local'> & {
  source?: Source
}) {
  return (
    <div ref={reveal} data-theme="dark" className={frameClass}>
      <PlayerLoading
        player={player}
        wait={wait}
        details={details}
        episode={episode}
        status={
          (!player.selectedSource && player.recovering) ||
          (source ? 'Conectando' : 'Procurando fonte')
        }
      />
    </div>
  )
}
