// The voices of a file that no player on this computer can sound (#6109): the
// Motor has no decoder for them, and marks them in the list it gives. A voice
// is known by its number in that list, which is the `id` of its audio track.

/** The mark, as the Motor writes it (packages/pc-service/unheard-list.patch). */
export const NO_DECODER = 'cloud.temestudo.finder.no-decoder'

export const UNHEARD_VOICE = 'Este computador não consegue tocar esta voz'

/** A voice of the Motor's list, before any of it is asked for. */
export type ListedVoice = {
  id: string
  /** None when the file does not say it, as with an only voice. */
  language: string
  /** `main`: the one the file starts with. */
  kind: 'main' | 'alternative'
  unheard: boolean
}

type Listed = {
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
    return [{ id: '0', language: '', kind: 'main', unheard: true }]
  return tracks.map((track, index) => ({
    id: String(index),
    language: track.lang ?? '',
    kind: track.default ? 'main' : 'alternative',
    unheard:
      track.characteristics?.split(',').some((c) => c.trim() === NO_DECODER) ??
      false,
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
