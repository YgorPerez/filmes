import { sourceSummary, type SourceDetail } from '@filmes/finder/source-details'
import type { Found } from './sources'

// What an old Chromecast plays (#4029): H.264 up to High 4.1 at 1080p, with AAC
// in stereo, in an MP4. Google's `canPlayType` says more than the device does,
// and a sound it does not decode is silence and no error, so the file is
// judged by its name before it is opened.

/** In place of what the browser says it opens. */
export const CAST_CAPABILITIES = {
  video: ['H.264'],
  audio: [] as string[],
  nativeContainers: ['mp4'],
  extension: false,
}
export const CAST_HEIGHT = 1080

/** Only numbered choices go over Cast. Release names and file IDs stay here. */
export function castSources(file: Found, cap: number) {
  const source = file.detail.next
  const choices = (file.listed ?? []).filter((detail) => {
    if (detail.next === source) return true
    if (detail.unplayable || (detail.resolution ?? 0) > cap) return false
    // Only resolution and release metadata are available before resolution.
    // The picked file's container is checked again before opening.
    const converts = { ...file.converts, packed: false }
    return (
      castPlays({ converts }, detail) !== 'convert' ||
      (!converts.never && !!converts.download)
    )
  })
  return {
    choices,
    report: {
      source,
      sources: choices.map(({ next }) => next),
      sourceNames: choices.map(({ next, resolution }) =>
        sourceSummary({ next, resolution }),
      ),
    },
  }
}

/** Ten bits a colour, and more frames than level 4.1 has at 1080p. */
const PICTURE =
  /\b(?:10[ .-]?bits?|hi10p?)\b|\b(?:4[89]|50|59|60|120)[ .]?fps\b/i
const SOUND =
  /\b(?:e-?ac-?3|ac-?3|ddp?a?(?=\d|\b)|dd\+|dolby|atmos|true-?hd|dts|flac|opus|mp3|l?pcm)/i

/** `convert`: it is outside of that. `ask`: its name does not say enough, and
 * the converted version is safer, where there is one. */
export function castPlays(
  { converts }: Pick<Found, 'converts'>,
  { resolution, codec, hdr, channels, release = '' }: Partial<SourceDetail>,
): 'plays' | 'ask' | 'convert' {
  const outside =
    converts.packed ||
    (resolution ?? 0) > CAST_HEIGHT ||
    (codec ?? 'H.264') !== 'H.264' ||
    Boolean(hdr?.length) ||
    (channels ?? '2.0') !== '2.0' ||
    PICTURE.test(release) ||
    SOUND.test(release)
  if (outside) return 'convert'
  const says = codec && resolution && /\baac/i.test(release)
  return says ? 'plays' : 'ask'
}
