import {
  type FilmPlayerProps,
  type Source,
  type usePlayer,
} from '@filmes/finder/web-player'
import type { CutPlay } from '@filmes/finder/cut-game'
import { OTHER_LANGUAGE } from '@filmes/finder/playback-recovery'
import { LoadingScreen } from './finder-player-panel'

// What the player shows from the tap to the first frame (#3237), apart from the player: this small chunk is there while
// the player's own arrives. The player draws the same screen in the same frame, so one takes the place of the other.

/** Acertar o corte of the wait that is on. It lives in `FilmPlayer`, above
 * every tree that draws a loading screen: this chunk's, the search's and
 * each source's. The game goes on from one to the next, and ends with the
 * first frame, or with the player (a failure, a cancel). */
export type Wait = { cut?: CutPlay; setCut: (cut?: CutPlay) => void }

export const tap =
  'grid place-items-center rounded-full text-fg transition-colors hover:bg-fg/15 focus-visible:outline-2 focus-visible:outline-fg data-hidden:hidden data-disabled:opacity-40'

// The player fits the screen with the app's bar (the tabs at a phone's foot,
// the header from 900px), held sideways too, and scrolls clear of it. Its
// own classes: a generic one here (mx-auto) would be generated again after
// the app's stylesheet and beat its responsive variants (finder-player.css).
const fit =
  '[--player-room:calc(var(--spacing-tab-room)+var(--tabs-room,0px))] min-[900px]:[--player-room:calc(4rem+var(--tabs-room,0px))] ms-auto me-auto max-w-[calc((100dvh-var(--player-room)-1rem)*16/9)] [&:fullscreen]:max-w-none scroll-mb-(--player-room) min-[900px]:scroll-mt-(--player-room) min-[900px]:scroll-mb-0'

export const frameClass =
  fit +
  ' @container group/player relative aspect-video w-full overflow-hidden rounded-md bg-canvas font-ui text-fg scheme-dark'

/** Brings the whole player into view as it starts (it may sit below the
 * ficha's header), and leaves it alone when it already is. */
export function reveal(frame: HTMLElement | null) {
  // A statement: a browser's scrollIntoView may return a promise, which
  // React would take for a cleanup.
  frame?.scrollIntoView({ block: 'nearest' })
}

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
      title={episode?.code ?? details?.title}
      backdrop={details?.backdrop ?? details?.poster}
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
