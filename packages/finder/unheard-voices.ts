// The voices of a file that no player on this computer can sound (#6109): the
// Motor has no decoder for them, and marks them in the list it gives. A voice
// is known by its number in that list, which is the `id` of its audio track.

/** The mark, as the Motor writes it (packages/pc-service/unheard-list.patch). */
export const NO_DECODER = 'cloud.temestudo.finder.no-decoder'

export const UNHEARD_VOICE = 'Este computador não consegue tocar esta voz'

/** A voice of a playlist, before any of it is asked for. */
export type ListedVoice = {
  /** `main`: the one the file starts with. */
  kind: 'main' | 'alternative'
  /** None when the file does not say it, as with an only voice. */
  language: string
  label: string
  unheard?: true
}

type Listed = {
  name?: string
  lang?: string
  default?: boolean
  characteristics?: string
}

/** The voices of the list hls.js read. An only voice has no line, and its mark
 * is of the whole list. */
export function listedVoices(
  tracks: readonly Listed[] = [],
  session?: Record<string, unknown> | null,
): ListedVoice[] {
  if (!tracks.length && session?.[NO_DECODER])
    return [{ kind: 'main', language: '', label: '', unheard: true }]
  return tracks.map(({ name = '', lang = '', characteristics, ...track }) => ({
    kind: track.default ? 'main' : 'alternative',
    language: lang,
    label: name,
    ...(characteristics?.split(',').some((c) => c.trim() === NO_DECODER) && {
      unheard: true as const,
    }),
  }))
}

const unheard = new WeakMap<HTMLVideoElement, ReadonlySet<string>>()
const NONE: ReadonlySet<string> = new Set()

/** The numbers of the voices of `video` that cannot be played here. */
export const unheardOn = (video: HTMLVideoElement | null | undefined) =>
  (video && unheard.get(video)) ?? NONE

export function setUnheard(video: HTMLVideoElement, voices: Iterable<string>) {
  unheard.set(video, new Set(voices))
}
