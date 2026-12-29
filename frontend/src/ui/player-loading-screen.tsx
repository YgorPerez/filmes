import { titleLine } from '@filmes/finder/title-card'
import type { Source, usePlayer } from '@filmes/finder/web-player'
import { OTHER_LANGUAGE } from '@filmes/finder/playback-recovery'
import { PREPARATION_CHOICES } from '@filmes/finder/preparation-words'
import { LoadingScreen } from './finder-player-panel'
import { frameClass, reveal, tap } from './player-frame'
import { episodeLine, type Wait } from './player-loading'
import { useSmallPlayer } from './player-panel-shape'
import type { About } from './player-details'
import { OpeningBar, OpeningPanel } from './player-panels'

// What the player shows from the tap to the first frame (#3237), apart from the player: this small chunk is there while
// the player's own arrives. The player draws the same screen in the same frame, so one takes the place of the other.

/** The ways out of a recovery: under the game, or, on the small player, at the
 * left of its one bottom row (#3780), where a long one takes two lines. */
function RecoveryActions({
  player,
  small,
}: {
  player: ReturnType<typeof usePlayer>
  small: boolean
}) {
  const way =
    tap + ' min-h-11 ' + (small ? 'px-2 text-caption text-balance' : 'px-4')
  return (
    <div
      data-ways={!small || undefined}
      className={
        small
          ? 'flex flex-1 [&>button]:pointer-events-auto'
          : 'flex flex-wrap items-center justify-center gap-2'
      }
    >
      <PreparationAnswers preparation={player.preparation} way={way} />
      <button
        className={way}
        type="button"
        onClick={() => player.stopRecovery(false)}
      >
        Cancelar
      </button>
      {!player.preparation && <OtherWays player={player} way={way} />}
    </div>
  )
}

/** What to do with a download that nobody can tell of (#4669). */
const PreparationAnswers = ({
  preparation,
  way,
}: Pick<ReturnType<typeof usePlayer>, 'preparation'> & { way: string }) =>
  preparation &&
  (['again', 'next'] as const).map((choice) => (
    <button
      key={choice}
      type="button"
      className={way}
      onClick={() => preparation.choose(choice)}
    >
      {PREPARATION_CHOICES[choice]}
    </button>
  ))

const OtherWays = ({
  player,
  way,
}: {
  player: ReturnType<typeof usePlayer>
  way: string
}) => (
  <>
    {player.watchAnotherLanguage && (
      <button
        type="button"
        className={way}
        onClick={player.watchAnotherLanguage}
      >
        {OTHER_LANGUAGE}
      </button>
    )}
    {!player.selectedSource && (player.source?.sources.length ?? 0) > 1 && (
      <button
        type="button"
        className={way}
        onClick={() => player.stopRecovery(true)}
      >
        Escolher fonte
      </button>
    )}
  </>
)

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
  const small = useSmallPlayer()
  const ways = player.recovering && (
    <RecoveryActions player={player} small={small} />
  )
  return (
    <>
      <LoadingScreen
        game={!small}
        local={local}
        title={episodeLine(about) ?? (details && titleLine(details))}
        backdrop={details?.backdrop}
        cut={wait.cut}
        onCut={wait.setCut}
        paused={wait.panel !== undefined}
        step={status}
        recovering={Boolean(ways)}
        still={player.preparation !== undefined}
      >
        {!small && ways}
      </LoadingScreen>
      <OpeningBar
        player={player}
        wait={wait}
        details={details}
        episode={about.episode}
        ways={small && ways}
      />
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
}: Omit<Parameters<typeof PlayerLoading>[0], 'status' | 'local'> & {
  source?: Source
}) {
  return (
    <div ref={reveal} data-player data-theme="dark" className={frameClass}>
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
