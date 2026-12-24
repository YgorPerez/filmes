import type { Source, usePlayer } from '@filmes/finder/web-player'
import { OTHER_LANGUAGE } from '@filmes/finder/playback-recovery'
import { LoadingScreen } from './finder-player-panel'
import { frameClass, reveal, tap } from './player-frame'
import { episodeLine, type Wait } from './player-loading'
import { OpeningBar, OpeningPanel, type About } from './player-panels'

// What the player shows from the tap to the first frame (#3237), apart from the player: this small chunk is there while
// the player's own arrives. The player draws the same screen in the same frame, so one takes the place of the other.

const way =
  tap + ' min-h-11 px-4 @max-2xl:absolute @max-2xl:px-1 @max-2xl:text-caption '
const foot = way + '@max-2xl:bottom-0 @max-2xl:@lg:bottom-3 '

/** The ways out of a recovery, under the game. A small frame has no room
 * there: they go to the corners the player's buttons leave free (#3466). */
function RecoveryActions({ player }: { player: ReturnType<typeof usePlayer> }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 @max-2xl:contents">
      <button
        className={foot + '@max-2xl:left-1 @max-2xl:@lg:left-4'}
        type="button"
        onClick={() => player.stopRecovery(false)}
      >
        Cancelar
      </button>
      {player.watchAnotherLanguage && (
        <button
          type="button"
          className={way + '@max-2xl:top-3 @max-2xl:right-2 @max-2xl:max-w-24'}
          onClick={player.watchAnotherLanguage}
        >
          {OTHER_LANGUAGE}
        </button>
      )}
      {!player.selectedSource && (player.source?.sources.length ?? 0) > 1 && (
        <button
          type="button"
          className={
            foot + '@max-2xl:left-17 @max-2xl:max-w-16 @max-2xl:@lg:left-20'
          }
          onClick={() => player.stopRecovery(true)}
        >
          Escolher fonte
        </button>
      )}
    </div>
  )
}

/** The loading screen at `status`, with the ways out of a recovery, and the
 * buttons and the panel the player already has (#3466). */
export function PlayerLoading({
  local,
  status,
  player,
  wait,
  ...about
}: About & {
  player: ReturnType<typeof usePlayer>
  wait: Wait
  local?: boolean
  status: string
}) {
  const { details } = about
  return (
    <>
      <LoadingScreen
        local={local}
        title={episodeLine(about) ?? details?.title}
        backdrop={details?.backdrop}
        cut={wait.cut}
        onCut={wait.setCut}
        paused={wait.panel !== undefined}
        step={status}
      >
        {player.recovering && <RecoveryActions player={player} />}
      </LoadingScreen>
      <OpeningBar player={player} wait={wait} details={details} />
      <OpeningPanel player={player} wait={wait} {...about} />
    </>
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
  onDetails,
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
        onDetails={onDetails}
        status={
          (!player.selectedSource && player.recovering) ||
          (source ? 'Conectando' : 'Procurando fonte')
        }
      />
    </div>
  )
}
