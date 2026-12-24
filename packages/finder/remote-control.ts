import type {
  liveController,
  Playback,
  RemoteFrame,
  RemoteInput,
  RemoteKey,
  TvScreen,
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

/** Áudio, Legenda and Fonte of what plays, each with its choices; none while
 * the next episode counts down. */
export function playbackLists(state: Playback, remote: Remote) {
  if (state.countdown !== undefined) return []
  const list = (
    type: 'audio' | 'subtitles' | 'source',
    label: string,
    values: readonly number[] = [],
    names: readonly string[] = [],
    selected?: number,
  ) => ({
    label,
    options: values.map((value, index) => ({
      label:
        value === 0
          ? 'Sem legendas'
          : [label + ' ' + value, names[index]].filter(Boolean).join(' · '),
      selected: value === selected,
      run: () => remote.command(state, type, value),
    })),
  })
  const { subtitles = [], subtitleNames = [] } = state
  return [
    list('audio', 'Áudio', state.audio, state.audioNames, state.selectedAudio),
    list(
      'subtitles',
      'Legenda',
      subtitles.length > 0 ? [0, ...subtitles] : [],
      ['', ...subtitleNames],
      state.selectedSubtitles,
    ),
    list('source', 'Fonte', state.sources, state.sourceNames, state.source),
  ].filter(({ options }) => options.length > 0)
}

/** Why the TV's volume may not change; none when it does. */
export function volumeNote(volume: TvScreen['volume']) {
  if (volume?.fixed)
    return 'Esta TV não deixa o Finder mudar o volume. Use o controle da TV.'
  if (volume?.unconfirmed)
    return 'A TV não confirmou a mudança. Se o som não mudou, use o controle da TV ou da caixa de som.'
}

/** What the TV takes now besides the keys: the field it is on and what it
 * plays; `idle` when neither, `waiting` before it says anything. */
export function remoteNow(screen?: TvScreen, frame?: RemoteFrame) {
  const field = screen?.field
  // The last report outlives the player it came from.
  const playing =
    frame?.type === 'state' && screen?.at !== 'app' ? frame : undefined
  return {
    note: volumeNote(screen?.volume),
    field,
    playing,
    waiting: !screen,
    idle: screen !== undefined && !field && !playing,
  }
}
