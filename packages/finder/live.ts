import { clockText } from './clock.ts'

export { clockText }

export type CastTitle = {
  film: string
  title: string
  item?: {
    episode: string
    season: number
    number: number
    code: string
    title: string
  }
}
export type Playback = {
  audio?: number[]
  subtitles?: number[]
  sources?: number[]
  /** Beside `audio`, `subtitles` and `sources`, one name for each (#3036). */
  audioNames?: string[]
  subtitleNames?: string[]
  sourceNames?: string[]
  selectedAudio?: number
  selectedSubtitles?: number
  hasNext?: boolean
  countdown?: boolean
  generation?: number
  episodeId?: string
  type: 'state'
  film: string
  playing: boolean
  position: number
  duration: number
  source?: number
  nonce: string
}
export type RemoteFrame =
  | Playback
  | { type: 'ready'; nonce: string }
  | { type: 'waiting'; controller: string }
  | { type: 'idle' | 'closed' }
  | { type: 'list'; ids: string[] }
// The frames of the remote for all of Finder (#3034), on the same socket
// `/api/tv/ao-vivo` as the ones above, which stay as they are.

/** A phone the TV remembers. */
export type RememberedRemote = { id: string; name: string; connected: boolean }

/** Why a "Conectar celular" code did not connect the phone. `household`: the
 * code is of another Casa, which the answer does not name. */
export type ClaimRefusal = 'used' | 'expired' | 'household' | 'invalid'

export type RemoteKey =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'ok'
  | 'back'
  | 'home'

/** What the remote does to the TV, relayed as sent. A key goes `down` and
 * `up`, and the TV repeats it in between; it has no nonce, so the last one
 * wins. A held key is said `down` again every second, or the TV lets it go.
 * A text is the field's whole value: never log it, it can be a PIN. */
export type RemoteInput =
  | { type: 'key'; key: RemoteKey; action: 'down' | 'up' }
  | { type: 'volume'; do: 'up' | 'down' | 'mute' }
  | { type: 'text'; value: string }
  /** The keyboard's Enter, on the focused field. */
  | { type: 'submit' }

/** Assistir na TV with nothing playing there (#3037): `film` is the series'
 * for an episode. The server adds who sends it. It has no nonce, since it
 * replaces nothing: a TV whose player is open answers `busy`. */
export type TvTitle = { film: string } & (
  | { episodeId?: never; season?: never; episode?: never }
  | { episodeId: string; season: number; episode: number }
)
export type SentTitle = {
  type: 'title'
  chooser: string
  controller: string
} & TvTitle
/** What the TV did with it. `asking`: the phone's profile is not the one
 * chosen there, and the TV asks. `nobody`: no one is chosen on it. */
export type TitleAnswer = 'opening' | 'asking' | 'nobody' | 'busy'

/** Where the TV is, sent on change and relayed to its remotes. The field is
 * the focused one, never with its value. */
export type TvScreen = {
  type: 'screen'
  at: 'app' | 'player'
  field?: { secret: boolean; numeric: boolean; label: string }
  volume?: {
    /** The TV lets no app change it. */
    fixed: boolean
    level: number
    max: number
    muted: boolean
    /** The last step left the level where it was: a TV that leaves it to
     * another device can look the same. */
    unconfirmed?: boolean
  }
}

/** Why the server closed a connection. `revoked`: the device lost its access,
 * and does not connect again by itself. `again`: the server could not check
 * it now. `forgotten`: the TV no longer remembers this phone. */
export const LIVE_CLOSE = { revoked: 1008, again: 4000, forgotten: 4001 }

/** From the TV: open while Finder is on the screen, with no Presentes. */
export type TvFrame =
  | { type: 'open'; household: string }
  /** The player opened for these Presentes, and reports as it always did;
   * with none, it closed. */
  | { type: 'viewing'; attendees: string[] }
  | { type: 'invite' }
  | { type: 'forget'; remote: string }
  | { type: 'title'; controller: string; answer: TitleAnswer }
  | TvScreen

/** To the TV. `expiresIn` is in seconds. */
export type TvReply =
  | { type: 'opened'; id: string; remotes: RememberedRemote[] }
  /** The whole list again, when a phone came, left, was renamed or removed. */
  | { type: 'remotes'; remotes: RememberedRemote[] }
  | { type: 'invite'; code: string; url: string; expiresIn: number }
  | SentTitle
  | RemoteInput

/** From the phone: `claim` spends a code, `watch` follows the open TVs that
 * remember it, `control` takes one of them. */
export type PhoneFrame =
  | { type: 'claim'; household: string; person: string; code: string }
  | { type: 'watch'; household: string; person: string }
  | { type: 'control'; id: string }
  | ({ type: 'title' } & TvTitle)
  | RemoteInput

/** To the phone. */
export type PhoneReply =
  | { type: 'connected'; tv: string; name: string }
  | { type: 'refused'; reason: ClaimRefusal }
  | { type: 'tvs'; tvs: { id: string; name: string }[] }
  | { type: 'title'; answer: TitleAnswer }
  | TvScreen

/** A title of the Casa's list as the TV takes it. */
export const castTarget = ({
  film,
  item,
}: Pick<CastTitle, 'film' | 'item'>): TvTitle =>
  item
    ? {
        film,
        season: item.season,
        episode: item.number,
        episodeId: item.episode,
      }
    : { film }

export function liveController(send: (frame: object) => void, now = Date.now) {
  let last: RemoteFrame | undefined
  let received = 0
  const fresh = () => now() - received < 10000
  const state = () => (fresh() && last?.type === 'state' ? last : undefined)
  function consume(basis: Playback | undefined, type: string, fields?: object) {
    const current = state()
    if (
      !basis ||
      !current ||
      current.generation !== basis.generation ||
      current.film !== basis.film ||
      current.episodeId !== basis.episodeId ||
      (type !== 'replace' && current.countdown !== basis.countdown)
    )
      return false
    last = undefined
    send({ type, nonce: current.nonce, ...fields })
    return true
  }
  return {
    state,
    receive(frame: RemoteFrame) {
      last = frame
      received = now()
    },
    /** Starts the title on a TV that waits for one. Over what is on, it
     * gives back what to run once she confirms: false when the TV plays
     * something else by then. */
    cast(target: TvTitle) {
      if (last?.type === 'ready' && fresh()) {
        const { nonce } = last
        last = undefined
        send({ type: 'start', ...target, nonce })
        return
      }
      const basis = state()
      if (!basis) return
      return () => consume(basis, 'replace', target)
    },
    command(
      basis: Playback | undefined,
      type:
        | 'play'
        | 'pause'
        | 'seek'
        | 'source'
        | 'audio'
        | 'subtitles'
        | 'cancel'
        | 'next',
      position?: number,
    ) {
      consume(
        basis,
        type,
        position === undefined
          ? undefined
          : type === 'seek'
            ? { position }
            : { value: position },
      )
    },
  }
}

/** Play, pause, the 10 seconds each way and the next episode. */
export function playbackSteps(
  state: Playback,
  remote: ReturnType<typeof liveController>,
) {
  function action(
    label: string,
    type: Parameters<typeof remote.command>[1],
    value?: number,
  ) {
    return { label, run: () => remote.command(state, type, value) }
  }
  const next = action('Próximo episódio', 'next')
  if (state.countdown !== undefined)
    return state.countdown
      ? [action('Cancelar contagem', 'cancel'), next]
      : [next]
  return [
    action('Voltar 10 s', 'seek', Math.max(0, state.position - 10000)),
    state.playing ? action('Pausar', 'pause') : action('Reproduzir', 'play'),
    action(
      'Avançar 10 s',
      'seek',
      Math.min(state.duration, state.position + 10000),
    ),
    ...(state.hasNext ? [next] : []),
  ]
}

export function playbackButtons(
  state: Playback,
  remote: ReturnType<typeof liveController>,
) {
  const steps = playbackSteps(state, remote)
  if (state.countdown !== undefined) return steps
  function choices(
    type: 'source' | 'audio' | 'subtitles',
    label: string,
    values: number[] = [],
    selected?: number,
  ) {
    return values.map((n) => ({
      label:
        (n ? label + ' ' + n : 'Sem legendas') +
        (n === selected ? ' · atual' : ''),
      run: () => remote.command(state, type, n),
    }))
  }
  return [
    ...steps.slice(0, 3),
    ...choices('source', 'Fonte', state.sources, state.source),
    ...choices('audio', 'Áudio', state.audio, state.selectedAudio),
    ...choices(
      'subtitles',
      'Legenda',
      state.subtitles?.length ? [0, ...state.subtitles] : [],
      state.selectedSubtitles,
    ),
    ...steps.slice(3),
  ]
}

export function playbackStatus({
  playing,
  position,
  duration,
  source,
}: Pick<Playback, 'playing' | 'position' | 'duration' | 'source'>) {
  return (
    (playing ? 'Em reprodução' : 'Em pausa') +
    ' · ' +
    clockText(position) +
    ' / ' +
    clockText(duration) +
    (source ? ' · Fonte ' + source : '')
  )
}
