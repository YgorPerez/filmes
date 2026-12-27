import {
  sourceNumber,
  resolutionLabel,
  type SourceDetail,
} from '@filmes/finder/source-details'
import {
  acceptsAudio,
  type AudioLists,
  languageBase,
  namesLanguage,
} from '@filmes/finder/language-lists'
import { type Found, voiceName } from './sources'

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
export function castSources(
  file: Found,
  profile: AudioLists & { maxResolution: number },
  quality: number | undefined,
  blocked: ReadonlySet<string | SourceDetail>,
) {
  const cap = profile.maxResolution
  const source = file.detail.next
  const converts = { ...file.converts, packed: false }
  const choices = (file.listed || []).filter((detail) => {
    if (detail.next === source) return true
    if (blocked.has(detail.fileId || detail)) return false
    if (detail.unplayable || (detail.resolution || 0) > cap) return false
    // Only resolution and release metadata are available before resolution.
    // The picked file's container is checked again before opening.
    return (
      castPlays({ converts }, detail) !== 'convert' ||
      (!converts.never && !!converts.download)
    )
  })
  const heights = new Set<number>()
  if (quality) heights.add(quality)
  for (const { next, resolution } of choices) {
    if (next !== source && resolution) heights.add(resolution)
  }
  const qualities = [...heights].sort((a, b) => b - a)
  const voices = castVoices(file, choices, profile)
  return {
    choices,
    voices,
    report: {
      ...voiceReport(voices),
      quality,
      qualities,
      source,
      sources: choices.map(({ next }) => next),
      sourceNames: choices.map(
        ({ next, resolution }) =>
          sourceNumber(next) +
          (resolution ? ' · ' + resolutionLabel(resolution) : ''),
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
    (resolution || 0) > CAST_HEIGHT ||
    (codec ?? 'H.264') !== 'H.264' ||
    Boolean(hdr?.length) ||
    (channels ?? '2.0') !== '2.0' ||
    PICTURE.test(release) ||
    SOUND.test(release)
  if (outside) return 'convert'
  const says = codec && resolution && /\baac/i.test(release)
  return says ? 'plays' : 'ask'
}

type Voice = {
  name: string
  selected: boolean
  track?: number
  other?: { detail: SourceDetail; language: string }
}

function alternatives(file: Found, detail: SourceDetail) {
  const { audio, assumedAudio, ambiguousAudio } = detail
  if (!audio || assumedAudio || detail.next === file.detail.next) return []
  if (
    (audio.length > 1 || ambiguousAudio) &&
    (file.converts.never || !file.converts.download)
  )
    return []
  return audio
}

/** The receiver keeps the file and language behind each numbered row. */
function castVoices(file: Found, choices: SourceDetail[], profile: AudioLists) {
  const accepts = (tag: string) =>
    acceptsAudio(profile, [tag], file.converts.original)
  const tracks = file.film && file.film.voices
  const rows: Voice[] = []
  if (tracks)
    tracks.names.forEach((name, track) => {
      const language = tracks.languages && tracks.languages[track]
      const selected = tracks.on() === track
      if (selected || !namesLanguage(language) || accepts(language!))
        rows.push({ name, selected, track })
    })

  // Keep direct voices in source order, even after switching files.
  const direct =
    !tracks && !file.detail.assumedAudio ? languageBase(file.audio ?? '') : ''
  const seen = new Set(tracks && tracks.languages)
  if (namesLanguage(direct)) {
    seen.add(direct)
    rows.push({ name: voiceName(direct), selected: true })
  }
  addVoices(file, choices, seen, accepts, rows)
  if (!tracks) {
    const rank = (row: Voice) =>
      row.other ? row.other.detail.next : (file.detail.next ?? 0)
    rows.sort((a, b) => rank(a) - rank(b))
  }
  return rows
}

function voiceReport(rows: Voice[]) {
  if (!rows.length) return {}
  const selected = rows.findIndex((row) => row.selected)
  return {
    audio: rows.map((_, index) => index + 1),
    audioNames: rows.map((row) => row.name),
    selectedAudio: selected < 0 ? undefined : selected + 1,
  }
}

function addVoices(
  file: Found,
  choices: SourceDetail[],
  seen: Set<string>,
  accepts: (tag: string) => boolean,
  rows: Voice[],
) {
  for (const detail of choices) {
    for (const tag of alternatives(file, detail)) {
      const language = languageBase(tag)
      if (!namesLanguage(language) || seen.has(language) || !accepts(language))
        continue
      seen.add(language)
      rows.push({
        name: voiceName(language),
        selected: false,
        other: { detail, language },
      })
    }
  }
}
