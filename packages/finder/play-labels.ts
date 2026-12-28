// What the player says of the audio track it plays and of each switch (#2097,
// map #2090): one wording for the web player and the Android one, whose port
// is PlayLabels.kt. play-labels-golden.json holds the examples both read.

import { type AirDate, futureAirDate, shortDate } from './dates.ts'
import { clockText } from './clock.ts'
import type { LeftSource } from './playback-recovery.ts'
import { resolutionLabel } from './source-details.ts'
import { languageName } from './subtitles.ts'

/** What a track says when the file does not name its language. */
export const UNKNOWN_LANGUAGE = 'idioma não informado'

/** `estéreo`, `5.1`...: an audio track's channels. */
export function channelsLabel(count?: number) {
  if (!count || count < 1) return undefined
  return (
    { 1: 'mono', 2: 'estéreo', 6: '5.1', 8: '7.1' }[count] ?? count + ' canais'
  )
}

const CODECS: Record<string, string> = {
  'audio/ac3': 'AC-3',
  'audio/eac3': 'E-AC-3',
  'audio/eac3-joc': 'E-AC-3 Atmos',
  'audio/ac4': 'AC-4',
  'audio/mp4a-latm': 'AAC',
  'audio/aac': 'AAC',
  'audio/vnd.dts': 'DTS',
  'audio/vnd.dts.hd': 'DTS-HD',
  'audio/vnd.dts.uhd': 'DTS:X',
  'audio/true-hd': 'TrueHD',
  'audio/opus': 'Opus',
  'audio/flac': 'FLAC',
  'audio/mpeg': 'MP3',
  'audio/vorbis': 'Vorbis',
  'audio/raw': 'PCM',
}

/** An audio codec by the name people know (`AC-3`), from its MIME type; a
 * name that is not a MIME type stays as it is. */
export function codecName(codec?: string) {
  if (!codec) return undefined
  return codec.includes('/') ? CODECS[codec.toLowerCase()] : codec
}

const known = (code?: string) =>
  code && code !== 'und' && code !== 'mul' && code !== 'zxx' ? code : undefined

/** An audio track of the file: what the player reads of it. */
export type AudioTrack = {
  /** Its place among the file's audio tracks, from 1. */
  position: number
  language?: string
  /** The name the file gives it ("Comentário do diretor"). */
  label?: string
  channels?: number
  /** The codec, by MIME type or by name. */
  codec?: string
}

/** `Faixa 2 · Inglês · 5.1 · AC-3`: the track's number, its language, its
 * channels and codec, then its own name when it says something else. */
export function audioTrackLabel(track: AudioTrack) {
  const code = known(track.language)
  const language = code ? languageName(code) : UNKNOWN_LANGUAGE
  const label = track.label?.trim()
  const named =
    label &&
    label.toLocaleLowerCase('pt-BR') !== language.toLocaleLowerCase('pt-BR')
  return [
    'Faixa ' + track.position,
    language,
    channelsLabel(track.channels),
    codecName(track.codec),
    named && label,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A switch the player tells in a short notice: which source, audio or
 * subtitle took over, by its label. */
export type Switch =
  /** `previous`: what made the player leave the last one by itself. */
  | { kind: 'source'; label: string; previous?: LeftSource }
  /** No file of the quality `from` kept up, and one of the lower quality `to`
   * plays (#5000). */
  | { kind: 'slow-quality'; from: number; to: number }
  | { kind: 'audio'; label: string }
  /** `label` null: the subtitles went off. */
  | { kind: 'subtitle'; label: string | null }

const PREVIOUS_SOURCE: Record<LeftSource, string> = {
  unopened: 'A fonte anterior não abriu. ',
  stopped: 'A fonte anterior parou de carregar. ',
  slow: 'A fonte anterior estava lenta. ',
}

/** The notice after a switch, made by her or by the player (a source that
 * did not open, or that stopped). */
export function switchNotice(change: Switch) {
  switch (change.kind) {
    case 'source':
      return (
        (change.previous ? PREVIOUS_SOURCE[change.previous] : '') +
        'Tocando: ' +
        change.label
      )
    case 'slow-quality':
      return `A fonte de ${resolutionLabel(change.from)} estava lenta. Tocando em ${resolutionLabel(change.to)}.`
    case 'audio':
      return 'Áudio: ' + change.label
    case 'subtitle':
      return change.label === null
        ? 'Legendas desligadas'
        : 'Legenda: ' + change.label
  }
}

/** What a card says of when its Episódio airs. */
export type EpisodeCalendar = AirDate & { year?: number | null }

export const UPCOMING_HEADING = 'Ainda não estrearam'
export const UPCOMING_WARNING = 'Pode ainda não estar disponível'

/** Find the boundary before a range or a virtual list hides any cards. */
export function upcomingStart(
  episodes: readonly (EpisodeCalendar & { episode: string })[],
  details?: ReadonlyMap<string, EpisodeCalendar>,
) {
  let start = episodes.length
  while (start > 0) {
    const item = episodes[start - 1]!
    if (!futureAirDate(details?.get(item.episode) ?? item)) break
    start--
  }
  return episodes[start]?.episode
}

/** Both ISO days come from the engine, independent of the device's zone. With
 * no calendar read there is only the year to say. */
export function episodeAirDate({ airDate, today, year }: EpisodeCalendar) {
  if (!today) return year ? String(year) : undefined
  if (!airDate) return year ? `Data a confirmar · ${year}` : 'Data a confirmar'
  const date = shortDate(airDate, Number(today.slice(0, 4)))
  if (airDate === today) return `Estreia hoje · ${date}`
  if (airDate < today) return `Estreou em ${date}`
  if (Date.parse(airDate) - Date.parse(today) === 86_400_000)
    return `Estreia amanhã · ${date}`
  return `Estreia em ${date}`
}

export const watchedLabel = 'Já visto'
export function episodeStatus(position?: number, next = false) {
  return position
    ? 'Continuar · ' + clockText(position)
    : next
      ? 'A seguir'
      : null
}

/** An episode's play button (#2103): one press plays it, on the web, the phone
 * and the TV, and each says it the same way. */
export function episodePlayLabel(
  episode: EpisodeCalendar & { code: string; title?: string },
  {
    watched,
    position,
    next,
  }: { watched?: boolean; position?: number; next?: boolean } = {},
) {
  return [
    (position ? 'Continuar ' : 'Reproduzir ') + episode.code,
    episode.title,
    position && clockText(position),
    !position && next && episodeStatus(undefined, true),
    watched && watchedLabel,
    futureAirDate(episode) && UPCOMING_WARNING,
  ]
    .filter(Boolean)
    .join(' · ')
}
