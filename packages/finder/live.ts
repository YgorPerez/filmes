import { clockText } from './clock.ts'
import type { PanelFrame } from './remote-panels.ts'
import type { QualityProof } from './quality-proof.ts'
import { barClock } from './seek-drag.ts'

export { clockText }

export type Playback = {
  audio?: number[]
  subtitles?: number[]
  qualities?: number[]
  quality?: number
  /** Beside `qualities`: what the play knows of each (#4672). An older
   * receiver says none. */
  qualityProofs?: QualityProof[]
  /** Beside `qualities`: the one language each is only in, when it is not hers
   * (#4669), as `só em inglês`; empty when it is. */
  qualityNotes?: string[]
  sources?: number[]
  /** Beside `audio`, `subtitles` and `sources`, one name for each (#3036). */
  audioNames?: string[]
  subtitleNames?: string[]
  sourceNames?: string[]
  /** The mark its player offers to skip now, and where it ends (#3766). */
  skip?: { label: string; to: number }
  /** What its player says of the pick under way, or how it ended (#3911). */
  pick?: string
  /** A manual Cast switch is under way and can be cancelled. */
  waiting?: boolean
  selectedAudio?: number
  selectedSubtitles?: number
  /** `synced`: its time was corrected, and may be undone (#5449). `replaced`:
   * it took the place of another one, and the same undoes it (#5462). */
  subtitleSettings?: {
    scale: number
    delay: number
    synced?: true
    replaced?: true
  }
  hasNext?: boolean
  countdown?: boolean
  generation?: number
  episodeId?: string
  /** Beside `episodeId`: the numbers of its season and of it there. */
  season?: number
  episode?: number
  type: 'state'
  film: string
  playing: boolean
  position: number
  duration: number
  source?: number
  /** Who holds this remote is among those who watch there (#3767); only from
   * a TV that accepts `here`. */
  mine?: boolean
  /** It plays, and waits for its file. */
  buffering?: boolean
  nonce: string
}
export type RemoteFrame =
  | Playback
  | ({ type: 'ready'; nonce: string } & Loading)
  | ({ type: 'idle' | 'closed' } & Loading)
/** The title its player looks for or opens, with nothing to control yet. An
 * older TV does not say it. */
type Loading = { loading?: LoadingTitle; failed?: FailedTitle }
/** The title that did not open there, and why, in the TV's words: Finder's
 * receiver on a Chromecast says it (#4174). */
export type FailedTitle = TvTitle & { why: string }
/** The button of the loading screen that leaves the title, on every TV. */
export const CANCEL = 'Cancelar'
/** `choices`: the buttons of its loading screen, in its words (#3999), and
 * `pick`, what it asks with them (#4920). `held`: a film that waits for its
 * only file, which the phone still pauses and jumps in (#6050). */
export type LoadingTitle = TvTitle & {
  choices?: readonly string[]
  pick?: string
  held?: Playback
}
/** What a remote controls now: what plays, or the film that waits. */
export function controlled(frame?: RemoteFrame) {
  if (frame?.type === 'state') return frame
  return frame?.type === 'idle' ? frame.loading?.held : undefined
}
// The frames of the remote for all of Finder (#3034), on the same socket
// `/api/tv/ao-vivo` as the ones above, which stay as they are.

/** A phone or a browser the TV remembers. */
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
  /** A button of the loading screen (#3999), by its words: one that left the
   * screen meanwhile does nothing. */
  | { type: 'choose'; value: string }

/** Assistir na TV with nothing playing there (#3037): `film` is the series'
 * for an episode. The server adds who sends it. It has no nonce: a TV whose
 * player is open answers `busy`. `position`, in ms, is Ver na TV's (#3768),
 * only for a TV that accepts `place`. */
export type TvTitle = { film: string; position?: number } & (
  | { episodeId?: never; season?: never; episode?: never }
  | { episodeId: string; season: number; episode: number }
)
/** The same film or episode, wherever each is. */
export const sameTitle = (
  a: Pick<TvTitle, 'film' | 'episodeId'>,
  b: Pick<TvTitle, 'film' | 'episodeId'>,
) => a.film === b.film && a.episodeId === b.episodeId
/** The sender said yes to replacing whatever the TV has (#4921), only for one
 * that accepts `replace`. It answers this title always. */
type Replaces = {
  replace?: true
  /** With no one chosen there the TV keeps the title until someone is
   * (#4924), only for one that accepts `wait`. */
  wait?: true
}
export type SentTitle = {
  type: 'title'
  chooser: string
  controller: string
} & Replaces &
  TvTitle
/** What the TV did with it. `asking`: the phone's profile is not the one
 * chosen there, and the TV asks. `nobody`: no one is chosen on it.
 * `waiting`: no one is chosen on it, and it keeps the title until someone is
 * (#4924), only for one sent with `wait`.
 * `declined`: only for a title with its place, whose sender waits to close its
 * own player. */
export type TitleAnswer =
  | 'opening'
  | 'asking'
  | 'waiting'
  | 'nobody'
  | 'busy'
  | 'declined'

/** What a TV takes beyond the first remote: it says it as it opens, and a
 * phone hears it as it takes the TV. One from before says nothing.
 * `place`: a title with the place to go on from, started, replaced or with
 * nothing on. The TV answers each one, `opening` once it plays it.
 * `replace`: a title in the place of what it opens, plays or is stuck on
 * (#4921). `wait`: a title while no one is chosen there, kept for a while
 * (#4924). The others: the panels of its player it answers with
 * (`remote-panels.ts`).
 * `here`: Ver aqui (#3767), closing its player once another one has the
 * title. */
export const TV_ACCEPTS = [
  'place',
  'replace',
  'wait',
  'here',
  'voice',
  'subtitles',
  'quality',
  'episodes',
  'details',
  'options',
] as const
/** `lists`: the lists in its reports are all it has to choose from (#4026).
 * Only the page of a TV's browser says it: the app has the panels instead. */
export const RECEIVER_ACCEPTS = [...TV_ACCEPTS, 'lists'] as const
export type TvAccepts = (typeof RECEIVER_ACCEPTS)[number]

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
 * it now. `forgotten`: the TV no longer remembers this remote. `taken`: the
 * same one took the TV on another connection, or the page of a TV's browser
 * was opened again elsewhere (#4024). */
export const LIVE_CLOSE = {
  revoked: 1008,
  again: 4000,
  forgotten: 4001,
  taken: 4002,
}

/** From the TV: open while Finder is on the screen, with no Presentes. */
export type TvFrame =
  /** `near`: marks of its addresses on the house's network (#4924), which only
   * a phone on that network can tell. */
  | {
      type: 'open'
      household: string
      accepts?: TvAccepts[]
      near?: string[]
    }
  /** A phone opened Finder here with this one-use code (#4924). */
  | { type: 'called'; code: string }
  /** The player opened for these Presentes, and reports as it always did;
   * with none, it closed. */
  | { type: 'viewing'; attendees: string[] }
  | { type: 'invite' }
  | { type: 'forget'; remote: string }
  | { type: 'title'; controller: string; answer: TitleAnswer }
  /** The title this remote sent gave its place to another (#4921). */
  | ({ type: 'replaced'; controller: string } & TvTitle)
  /** It let go of the title the remote plays now, its place saved. */
  | { type: 'here'; controller: string }
  | TvScreen
  | TvReport

/** What the player says of itself, every 2.5 seconds and on each change. The
 * server gives each one a nonce as it passes it on. */
export type TvReport =
  | (Omit<Playback, 'nonce' | 'generation'> & {
      generation: number
      sample: number
    })
  | ({ type: 'idle' } & Loading)

/** What a remote asks of the player, on the report it saw. It is spent with
 * the first one. */
export type TvCommand = { generation: number; sample: number } & (
  | {
      type:
        | 'play'
        | 'pause'
        | 'next'
        | 'cancel'
        | 'subtitleReset'
        | 'subtitleUndo'
    }
  | { type: 'seek'; position: number }
  | {
      type:
        | 'quality'
        | 'source'
        | 'audio'
        | 'subtitles'
        | 'subtitleScale'
        | 'subtitleDelay'
      value: number
    }
  /** A title in the place of what plays, or on a player with nothing on. */
  | ({
      type: 'start' | 'replace'
      chooser: string
      controller: string
    } & TvTitle)
)

/** To the TV. `expiresIn` is in seconds. */
export type TvReply =
  | { type: 'opened'; id: string; remotes: RememberedRemote[] }
  /** The whole list again, when a phone came, left, was renamed or removed. */
  | { type: 'remotes'; remotes: RememberedRemote[] }
  /** `qrSvg`: `url` drawn, for the page of a TV's browser (#4024). */
  | {
      type: 'invite'
      code: string
      url: string
      qrSvg?: string
      expiresIn: number
    }
  /** Someone spent the code: the TV shows another. A phone that comes back
   * is only in `remotes`. */
  | { type: 'claimed'; code: string; name: string }
  | SentTitle
  /** The remote gave the TV up, with Sair do controle: what plays with the
   * profile it handed over ends. One that only disconnects is in `remotes`. */
  | { type: 'left'; controller: string }
  /** The remote shows this title's picture (#3767): if it is what plays
   * here, this player saves the place, closes and answers. */
  | ({ type: 'here'; controller: string } & TvTitle)
  | RemoteInput
  | TvCommand

/** From the phone, or the site's remote (#3040): `claim` spends a code, `watch` follows the open TVs that
 * remember it, `control` takes one of them, `release` gives it up. */
export type PhoneFrame =
  | { type: 'claim'; household: string; person: string; code: string }
  /** Asks for a one-use code to open Finder on a TV where it is closed
   * (#4924). `tv`: the one it opens, as an earlier code told it. */
  | { type: 'call'; tv?: string }
  /** It gave up: the code is good for nothing. */
  | { type: 'hangUp' }
  | { type: 'watch'; household: string; person: string }
  | { type: 'control'; id: string }
  /** Sair do controle: it controls no TV, and stays connected. */
  | { type: 'release' }
  | ({ type: 'title' } & Replaces & TvTitle)
  | ({ type: 'here' } & TvTitle)
  | RemoteInput

/** To the phone. */
export type PhoneReply =
  | { type: 'connected'; tv: string; name: string; accepts?: TvAccepts[] }
  | { type: 'refused'; reason: ClaimRefusal }
  /** For the link that opens the TV. `expiresIn` is in seconds. */
  | { type: 'call'; code: string; expiresIn: number }
  /** The TV gave the code back: this is the one that opened, and `connected`
   * comes next. */
  | { type: 'called'; tv: string; name: string }
  /** Another Casa's TV gave it back, or one that removed this phone. */
  | { type: 'uncalled'; reason: 'household' | 'forgotten' }
  /** `cast`: the site has a receiver of its own for a Chromecast (#4030). An
   * older one does not say it. `replaced`: the last title of this device that
   * gave its place to another (#4921), for the page that sent it. */
  | {
      type: 'tvs'
      tvs: { id: string; name: string; near?: string[] }[]
      cast?: boolean
      replaced?: TvTitle
    }
  | { type: 'title'; answer: TitleAnswer }
  | { type: 'here' }
  | TvScreen
  | PanelFrame

export function liveController(send: (frame: object) => void, now = Date.now) {
  let last: RemoteFrame | undefined
  let received = 0
  const fresh = () => now() - received < 10000
  const state = () => (fresh() ? controlled(last) : undefined)
  function consume(basis: Playback | undefined, type: string, fields?: object) {
    const current = state()
    if (
      !basis ||
      !current ||
      current.generation !== basis.generation ||
      current.film !== basis.film ||
      current.episodeId !== basis.episodeId ||
      current.countdown !== basis.countdown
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
    /** Starts the title on a TV that waits for one, or puts it in the place
     * of what is on, which she confirmed. False when the TV said nothing
     * lately that takes it. */
    cast(target: TvTitle) {
      if (last?.type !== 'ready' || !fresh())
        return consume(state(), 'replace', target)
      const { nonce } = last
      last = undefined
      send({ type: 'start', ...target, nonce })
      return true
    },
    command(
      basis: Playback | undefined,
      type:
        | 'play'
        | 'pause'
        | 'seek'
        | 'quality'
        | 'source'
        | 'audio'
        | 'subtitles'
        | 'subtitleScale'
        | 'subtitleDelay'
        | 'subtitleReset'
        | 'subtitleUndo'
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
    icon: 'back' | 'play' | 'pause' | 'forward' | 'next' | 'cancel',
    label: string,
    type: Parameters<typeof remote.command>[1],
    value?: number,
  ) {
    return { icon, label, run: () => remote.command(state, type, value) }
  }
  const next = action('next', 'Próximo episódio', 'next')
  if (state.countdown !== undefined)
    return state.countdown
      ? [action('cancel', 'Cancelar contagem', 'cancel'), next]
      : [next]
  return [
    action('back', 'Voltar 10 s', 'seek', Math.max(0, state.position - 10000)),
    state.playing
      ? action('pause', 'Pausar', 'pause')
      : action('play', 'Reproduzir', 'play'),
    action(
      'forward',
      'Avançar 10 s',
      'seek',
      Math.min(state.duration, state.position + 10000),
    ),
    ...(state.hasNext ? [next] : []),
  ]
}

export function playbackStatus({
  playing,
  buffering,
  position,
  duration,
  source,
}: Pick<
  Playback,
  'playing' | 'buffering' | 'position' | 'duration' | 'source'
>) {
  const playback = playing ? 'Em reprodução' : 'Em pausa'
  return (
    (buffering ? 'Carregando' : playback) +
    ' · ' +
    barClock(position) +
    ' / ' +
    barClock(duration) +
    (source ? ' · Fonte ' + source : '')
  )
}
