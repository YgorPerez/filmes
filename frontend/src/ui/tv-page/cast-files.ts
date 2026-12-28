import type { RestrictedFiles } from '@filmes/finder/player-pick'
import type { TriedCopies } from '@filmes/finder/quality-proof'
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
  blocked: RestrictedFiles,
  tried: TriedCopies,
) {
  const cap = profile.maxResolution
  const source = file.detail.next
  const converts = { ...file.converts, packed: false }
  const choices = (file.listed || []).filter((detail) => {
    if (detail.next === source) return true
    if (blocked.excludes(detail)) return false
    if (detail.unplayable || (detail.resolution || 0) > cap) return false
    // Only resolution and release metadata are available before resolution.
    // The picked file's container is checked again before opening.
    return (
      castPlays({ converts }, detail) !== 'convert' ||
      (!converts.never && !!converts.download)
    )
  })
  const copies = qualityCopies(file, choices, quality, tried)
  const qualities = [...copies.keys()].sort((a, b) => b - a)
  const voices = castVoices(file, choices, profile)
  return {
    choices,
    voices,
    report: {
      ...voiceReport(voices),
      quality,
      qualities,
      qualityProofs: qualities.map((height) =>
        tried.proof(height, copies.get(height)!),
      ),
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

/** The copies left of each quality, besides the file on now. One that this
 * play tried stays in Fonte, where she can ask for it again. */
function qualityCopies(
  file: Found,
  choices: SourceDetail[],
  quality: number | undefined,
  tried: TriedCopies,
) {
  const copies = new Map<number, SourceDetail[]>()
  if (quality) copies.set(quality, [])
  for (const detail of choices) {
    const { resolution } = detail
    if (!resolution || sameFile(file, detail) || tried.spent(detail)) continue
    copies.set(resolution, (copies.get(resolution) ?? []).concat(detail))
  }
  return copies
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
  tracks: number[]
  choices: SourceDetail[]
  language: string
}

export function sameFile(file: Found, detail: Found['detail']) {
  return (
    detail.next === file.detail.next ||
    (!!detail.fileId && detail.fileId === file.detail.fileId)
  )
}

function alternatives(file: Found, detail: SourceDetail) {
  const { audio, assumedAudio, ambiguousAudio } = detail
  if (!audio || assumedAudio || sameFile(file, detail)) return []
  if (
    (audio.length > 1 || ambiguousAudio) &&
    (file.converts.never || !file.converts.download)
  )
    return []
  return audio
}

// Keep one numbered row per language. A track without a language stands alone.
function castVoices(file: Found, choices: SourceDetail[], profile: AudioLists) {
  const accepts = (tag: string) =>
    acceptsAudio(profile, [tag], file.converts.original)
  const rows: Voice[] = []
  function voice(language: string, name?: string) {
    const known =
      namesLanguage(language) && rows.find((row) => row.language === language)
    if (known) return known
    const row: Voice = {
      name: name ?? voiceName(language),
      language,
      selected: false,
      choices: [],
      tracks: [],
    }
    rows.push(row)
    return row
  }
  const tracks = file.film?.voices
  if (tracks)
    tracks.names.forEach((name, track) => {
      const language = languageBase(tracks.languages?.[track] ?? '')
      const selected = tracks.on() === track
      if (!selected && namesLanguage(language) && !accepts(language)) return
      const row = voice(language, name)
      row.tracks.push(track)
      row.selected ||= selected
    })
  else if (!file.detail.assumedAudio) {
    const direct = languageBase(file.audio ?? '')
    if (namesLanguage(direct)) voice(direct).selected = true
  }

  addVoices(file, choices, accepts, voice)
  // Keep direct voices in source order, even after switching files.
  if (!tracks) {
    const rank = (row: Voice) =>
      row.selected ? file.detail.next! : row.choices[0]!.next
    rows.sort((a, b) => rank(a) - rank(b))
  }
  return rows
}

function voiceReport(rows: Voice[]) {
  if (!rows.length) return {}
  return {
    audio: rows.map((_, index) => index + 1),
    audioNames: rows.map((row) => row.name),
    selectedAudio: rows.findIndex((row) => row.selected) + 1 || undefined,
  }
}

function addVoices(
  file: Found,
  choices: SourceDetail[],
  accepts: (tag: string) => boolean,
  voice: (language: string) => Voice,
) {
  for (const detail of choices) {
    for (const tag of alternatives(file, detail)) {
      const language = languageBase(tag)
      if (!namesLanguage(language) || !accepts(language)) continue
      voice(language).choices.push(detail)
    }
  }
}
