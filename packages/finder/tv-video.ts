// A video she opens on the TV (#4521), from the Vídeos of a title: YouTube's
// player alone in a page, as the trailer's (`trailer.ts`), with its sound, and
// what its messages make of the screen over it (`tv-video-player.tsx`).
import type { FailureCode } from '@filmes/engine/failure-codes'
import { command, playerPage } from './trailer.ts'
import { youtubeId } from './youtube.ts'

/** A step of the arrows, as in the player of the films. */
const STEP = 10

/** The page of a video for `TrailerView.kt`, or null for a link that is not
 * YouTube's. */
export function videoPage(link: string) {
  const id = youtubeId(link)
  if (!id) return null
  const params = new URLSearchParams({
    autoplay: '1',
    controls: '0',
    playsinline: '1',
    rel: '0',
    disablekb: '1',
    iv_load_policy: '3',
    enablejsapi: '1',
  })
  return playerPage(
    `https://www.youtube-nocookie.com/embed/${id}?${params}`,
    /playerState|currentTime|duration|onError/,
  )
}

export const VIDEO_ORDER = {
  play: command('playVideo'),
  pause: command('pauseVideo'),
  /** `true`: it loads what it does not have yet. */
  seek: (to: number) => command('seekTo', to, true),
} as const

export type VideoState = {
  readonly phase: 'loading' | 'playing' | 'paused' | 'ended' | 'failed'
  /** In seconds; no `duration` until the player says it. */
  readonly at: number
  readonly duration: number
  /** Where she took it, until the player is there. */
  readonly sought?: number
  /** Why it failed: YouTube's number, or ours. */
  readonly cause?: string | number
}

export const STARTS: VideoState = { phase: 'loading', at: 0, duration: 0 }

/** Causes that are ours: from `TrailerView.kt`, and none said in time. */
const OURS = ['no_web_view', 'web_view_gone', 'no_answer'] as const

export const videoFailed = (
  state: VideoState,
  cause: VideoState['cause'],
): VideoState => ({ ...state, phase: 'failed', cause })

/** YouTube's `playerState`; the others (it buffers, it has not started) change
 * nothing. */
const PHASES: Readonly<Record<number, VideoState['phase']>> = {
  0: 'ended',
  1: 'playing',
  2: 'paused',
}

/** How near the player must be to where she took it. */
const NEAR = 3

type Said = {
  event?: string
  info?:
    | string
    | number
    | { playerState?: number; currentTime?: number; duration?: number }
    | null
} | null

function parsed(message: string) {
  try {
    return JSON.parse(message) as Said
  } catch {
    // Not a message of the player's: a page may post anything.
    return null
  }
}

/** The state after a message of the player's; the same one when it says
 * nothing new. */
export function videoHeard(state: VideoState, message: string): VideoState {
  const said = parsed(message)
  if (state.phase === 'failed' || !said?.info) return state
  const { event, info } = said
  if (event === 'onError')
    return videoFailed(state, typeof info === 'object' ? undefined : info)
  if (typeof info !== 'object') return state
  const { playerState = NaN, currentTime, duration } = info
  const there =
    currentTime !== undefined &&
    (state.sought === undefined || Math.abs(currentTime - state.sought) < NEAR)
  const next: VideoState = {
    phase: PHASES[playerState] ?? state.phase,
    at: there ? currentTime : state.at,
    duration: duration || state.duration,
    ...(!there && state.sought !== undefined && { sought: state.sought }),
  }
  return next.phase === state.phase &&
    next.at === state.at &&
    next.duration === state.duration &&
    next.sought === state.sought
    ? state
    : next
}

/** A step of the arrows, from where the last one took it. */
export function videoSeek(state: VideoState, by: 1 | -1): VideoState {
  const { phase, at, duration } = state
  if ((phase !== 'playing' && phase !== 'paused') || !duration) return state
  const to = Math.max(0, Math.min(duration - 1, at + by * STEP))
  return { ...state, at: to, sought: to }
}

/** The code of its Relatório de falha: never a text that came from the page. */
export function videoCode({
  phase,
  cause,
}: VideoState): FailureCode<'page'> | undefined {
  if (phase !== 'failed') return undefined
  if (typeof cause === 'number' && cause > 0 && cause < 1000)
    return `video_refused_${Math.floor(cause)}`
  const ours = OURS.find((known) => known === cause)
  return ours ? `video_${ours}` : 'video_failed'
}

/** YouTube's: 100, it is gone or private; 101 and 150, its owner lets it play
 * only there. */
const GONE = 100
const ONLY_THERE = [101, 150]

/** What the screen says of one that failed, and whether to offer it again. */
export function videoWords({ cause }: VideoState) {
  if (cause === 'no_web_view')
    return {
      said: 'Esta TV não consegue abrir os vídeos do YouTube.',
      again: false,
    }
  if (cause === GONE)
    return { said: 'Este vídeo saiu do YouTube.', again: false }
  if (ONLY_THERE.includes(Number(cause)))
    return {
      said: 'O YouTube não deixa tocar este vídeo aqui.',
      again: false,
    }
  return { said: 'O vídeo não abriu.', again: true }
}
