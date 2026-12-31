import { PROOF_WORDS } from './quality-proof.ts'
import { resolutionLabel } from './source-details.ts'
import {
  controlled,
  type liveController,
  type Playback,
  type RemoteFrame,
  type RemoteInput,
  type RemoteKey,
  type TvScreen,
} from './live.ts'

// What the phone's remote does with a touch (#3036), apart from how it looks
// (`remote-view.tsx`).

/** How often a held arrow is said again: the TV lets go of a silent one. */
export const RENEW_MS = 1000
/** React Native says a touch's press up to this long after the finger is up. */
const SAME_TOUCH_MS = 300

/** The keys the TV repeats while held. The others act once for each press. */
const ARROWS = new Set<RemoteKey>(['up', 'down', 'left', 'right'])

export function remoteKeys(
  send: (frame: RemoteInput) => void,
  /** Runs it every `RENEW_MS`; what it gives back stops it. */
  repeat: (run: () => void) => () => void,
  now = Date.now,
) {
  let held: { key: RemoteKey; stop?: () => void } | undefined
  let ended = -Infinity
  const say = (key: RemoteKey, action: 'down' | 'up') =>
    send({ type: 'key', key, action })
  function release() {
    if (!held) return
    held.stop?.()
    say(held.key, 'up')
    held = undefined
    ended = now()
  }
  return {
    down(key: RemoteKey) {
      release()
      say(key, 'down')
      held = {
        key,
        ...(ARROWS.has(key) && { stop: repeat(() => say(key, 'down')) }),
      }
    },
    up(key: RemoteKey) {
      if (held?.key === key) release()
    },
    /** A press with no touch behind it: the screen reader's. */
    press(key: RemoteKey) {
      if (held || now() - ended < SAME_TOUCH_MS) return
      say(key, 'down')
      say(key, 'up')
    },
    release,
  }
}

type Remote = ReturnType<typeof liveController>

/** Voz, Legenda, Qualidade and Fonte of what plays, each with its choices, in the
 * player's words; none while the next episode counts down. */
export function playbackLists(state: Playback, remote: Remote) {
  if (state.countdown !== undefined) return []
  const list = (
    icon: 'quality' | 'voice' | 'subtitles' | 'source',
    label: string,
    type: 'quality' | 'audio' | 'subtitles' | 'source',
    values: readonly number[] = [],
    names: readonly string[] = [],
    selected?: number,
    notes: readonly string[] = [],
  ) => ({
    icon,
    label,
    options: values.map((value, index) => ({
      label:
        value === 0
          ? 'Desligada'
          : choiceName(label, value, names[index], names),
      note: notes[index] || undefined,
      selected: value === selected,
      run: () => remote.command(state, type, value),
    })),
  })
  const { subtitles = [], subtitleNames = [] } = state
  return [
    list(
      'voice',
      'Voz',
      'audio',
      state.audio,
      state.audioNames,
      state.selectedAudio,
    ),
    list(
      'subtitles',
      'Legenda',
      'subtitles',
      subtitles.length > 0 ? [0, ...subtitles] : [],
      ['', ...subtitleNames],
      state.selectedSubtitles,
    ),
    list(
      'quality',
      'Qualidade',
      'quality',
      state.qualities,
      state.qualities?.map(resolutionLabel),
      state.quality,
      state.qualities?.map((_, at) => qualityNote(state, at)),
    ),
    list(
      'source',
      'Fonte',
      'source',
      state.sources,
      state.sourceNames,
      state.source,
    ),
  ].filter(({ options }) => options.length > 0)
}

/** What the row of a quality says under it, as in the player. */
function qualityNote(
  { qualityNotes = [], qualityProofs = [] }: Playback,
  at: number,
) {
  const proof = qualityProofs[at]
  return [qualityNotes[at], proof && PROOF_WORDS[proof]]
    .filter(Boolean)
    .join(' · ')
}

/** The skip the TV's player offers now: none while the next episode counts
 * down. */
export function skipStep(state: Playback, remote: Remote) {
  const { skip, countdown } = state
  if (!skip || countdown !== undefined) return
  const { label, to } = skip
  return { label, run: () => remote.command(state, 'seek', to) }
}

/** A choice by its name. The number is for one without a name, and for two
 * of the same. */
function choiceName(
  list: string,
  value: number,
  name: string | undefined,
  names: readonly string[],
) {
  if (!name) return `${list} ${value}`
  const alone = names.indexOf(name) === names.lastIndexOf(name)
  return alone ? name : `${name} · ${value}`
}

/** Why the TV's volume may not change; none when it does. */
export function volumeNote(volume: TvScreen['volume']) {
  if (volume?.fixed)
    return 'Esta TV não deixa o Finder mudar o volume. Use o controle da TV.'
  if (volume?.unconfirmed)
    return 'A TV não confirmou a mudança. Se o som não mudou, use o controle da TV ou da caixa de som.'
}

/** What the TV takes now besides the keys: the field it is on and what it
 * plays or loads; `idle` when none, `waiting` before it says anything. */
export function remoteNow(screen?: TvScreen, frame?: RemoteFrame) {
  const field = screen?.field
  // The last report outlives the player it came from.
  const playing = screen?.at !== 'app' ? controlled(frame) : undefined
  const loading =
    frame && frame.type !== 'state' && screen?.at !== 'app'
      ? frame.loading
      : undefined
  const failed = frame?.type === 'idle' ? frame.failed : undefined
  return {
    note: volumeNote(screen?.volume),
    field,
    playing,
    loading,
    failed,
    waiting: !screen,
    idle: screen !== undefined && !field && !playing && !loading && !failed,
  }
}

/** What the remote shows (#3764): the player's controls over the picture of
 * what plays, or the keys of the whole remote. */
export type RemoteFace = 'player' | 'keys'
type Now = Pick<ReturnType<typeof remoteNow>, 'field' | 'playing' | 'loading'>
/** The face for the film, and the one over the TV's `field`. */
export type RemoteFaces = {
  film: RemoteFace
  over: RemoteFace
  field?: string
}
export const FIRST_FACES: RemoteFaces = { film: 'player', over: 'keys' }

/** The faces after what the TV says now. A new field takes the keys, and
 * once the player closes the next film has the player's face again. */
export function followTv(
  faces: RemoteFaces,
  screen?: TvScreen,
  frame?: RemoteFrame,
): RemoteFaces {
  const { field, playing } = remoteNow(screen, frame)
  const on = field && JSON.stringify(field)
  // Between two sources the TV says it plays nothing, still in the player.
  const closed = !playing && screen?.at !== 'player'
  const next: RemoteFaces = {
    film: closed ? 'player' : faces.film,
    over: on === faces.field ? faces.over : 'keys',
    field: on,
  }
  const same =
    next.film === faces.film &&
    next.over === faces.over &&
    next.field === faces.field
  return same ? faces : next
}

/** Nothing plays or loads: the keys, whatever she chose. */
export function shownFace(
  { film, over }: RemoteFaces,
  { field, playing, loading }: Now,
): RemoteFace {
  if (!playing && !loading) return 'keys'
  return field ? over : film
}

/** The faces once she presses the button for the other one. */
export function chooseFace(faces: RemoteFaces, now: Now): RemoteFaces {
  const other = shownFace(faces, now) === 'player' ? 'keys' : 'player'
  return now.field ? { ...faces, over: other } : { ...faces, film: other }
}

/** The one button between the two faces, on each of them. */
export const FACE_BUTTON: Record<RemoteFace, string> = {
  player: 'Controle completo',
  keys: 'Voltar ao player',
}

export const whereItPlays = (tv: string, loading = false) => {
  const there = (/^chromecast/i.test(tv) ? 'no ' : 'na ') + tv
  return loading ? `Carregando ${there}…` : 'Tocando ' + there
}

/** The title the TV plays or loads, and what it says of a pick (#3911). */
export type OnTv = Pick<
  Playback,
  'film' | 'episodeId' | 'season' | 'episode' | 'pick'
>

/** What plays, as this device read it: the TV says only its id. */
export type RemoteTitle = {
  title: string
  /** The wide picture. */
  picture?: string | null
  /** A series' episodes, for the name of the one that plays. */
  episodes?: readonly { episode: string; title: string | null }[]
}

const episodeCode = ({ season, episode }: OnTv) =>
  season && episode ? `T${season}E${episode}` : undefined

/** Where "Ver mais detalhes" goes (#3766): the page of what plays, a show's
 * on the episode. None for a title this device did not read. */
export function titlePage(playing: Playback, title?: RemoteTitle) {
  if (!title) return
  const show = playing.episodeId !== undefined
  return {
    id: playing.film,
    show,
    code: show ? episodeCode(playing) : undefined,
  }
}

/** "T1E2 · Plataforma 2"; none for a film. */
export function episodeOf(
  playing: OnTv,
  episodes: RemoteTitle['episodes'] = [],
) {
  const { episodeId } = playing
  if (episodeId === undefined) return
  const name = episodes.find((each) => each.episode === episodeId)?.title
  return [episodeCode(playing), name].filter(Boolean).join(' · ') || undefined
}
