// What the player says of each Fonte de reprodução (#2046, map #2041): the
// server reads it from the addons (`frontend/server/addons/release.ts`) and
// sends it beside the sources' numbers; Opções › Fonte groups it by
// resolution. Every label is numbered ("Fonte 2 · 1080p · HEVC · 2,8 GB",
// #2097), and the Android port (SourceDetails.kt) says the same:
// play-labels-golden.json holds the examples both tests read.

import { languageName, languageBase } from './subtitles.ts'

/** Why a browser does not play a torrent of the list (#2639): it plays none,
 * no peer reaches it, it does not open the format, or it failed there. */
export type TorrentReason = 'browser' | 'peers' | 'format' | 'failed'

export type SourceDetail = {
  /** The source's number, as `Source.sources` lists it: its rank. */
  next: number
  fileId?: string
  /** The picture's height. */
  resolution?: number
  release?: string
  codec?: string
  /** Dolby Vision (`DV`) and the HDR format. */
  hdr?: string[]
  /** In bytes. */
  size?: number
  /** Audio languages (`pt-BR`, `en`...). */
  audio?: string[]
  /** `advertised`: the listing names it (#2568); `confirmed`: the device
   * found the track in the file, or the server in the header or the playlist
   * of a link. */
  audioEvidence?: 'advertised' | 'confirmed'
  ambiguousAudio?: boolean
  channels?: string
  /** The addons that list it. */
  addons?: string[]
  /** Known to play by itself for whoever asks (#3315). */
  selfSufficient?: true
}

/** A source as Opções › Fonte lists it. */
export type SourceRow = {
  next: number
  /** Its number, then what it is: codec, HDR, size, audio, the
   * addons that list it. */
  badges: string[]
  release?: string
  /** `recomendada` on the best ranked, `em reprodução` on the one playing. */
  notes: string[]
}
export type SourceGroup = { label: string; rows: SourceRow[] }

const ADDONS: Record<string, string> = {
  torrentio: 'Torrentio',
  mediafusion: 'MediaFusion',
  comet: 'Comet',
  brazuca: 'Brazuca',
}

/** `4K`, `1080p`...; a source of unknown height is in `Outras`. */
export function resolutionLabel(height?: number) {
  if (height === undefined) return 'Outras'
  if (height >= 4320) return '8K'
  return height >= 2160 ? '4K' : height + 'p'
}

/** `Fonte 2`: the number a source keeps in every list and notice. */
export const sourceNumber = (next: number) => 'Fonte ' + next

function sizeLabel(bytes: number) {
  const gb = bytes / 1024 ** 3
  const [amount, unit] = gb >= 1 ? [gb, 'GB'] : [bytes / 1024 ** 2, 'MB']
  const digits = unit === 'GB' ? 1 : 0
  return (
    amount.toLocaleString('pt-BR', { maximumFractionDigits: digits }) +
    ' ' +
    unit
  )
}

function audioLabel(audio: string[] = [], channels?: string) {
  const languages =
    audio.length > 3
      ? audio.length + ' idiomas'
      : audio.map((code) => code.toUpperCase()).join(' · ')
  return [languages, channels].filter(Boolean).join(' ') || undefined
}

function providerLabel({ addons = [] }: SourceDetail) {
  return addons.map((name) => ADDONS[name] ?? name).join(' + ') || undefined
}

function badgesOf(detail: SourceDetail) {
  const { codec, hdr, size, audio, channels } = detail
  return [
    sourceNumber(detail.next),
    codec,
    hdr?.join(' · '),
    size === undefined ? undefined : sizeLabel(size),
    audioLabel(audio, channels),
    providerLabel(detail),
  ].filter((badge): badge is string => Boolean(badge))
}

/** The sources by resolution, the highest first and the unknown last; in a
 * group, the server's rank. */
export function sourceGroups(
  details: readonly SourceDetail[],
  playing: number,
): SourceGroup[] {
  const best = Math.min(...details.map((d) => d.next))
  const sorted = [...details].sort(
    (a, b) => (b.resolution ?? -1) - (a.resolution ?? -1) || a.next - b.next,
  )
  const groups = new Map<string, SourceDetail[]>()
  for (const detail of sorted) {
    const label = resolutionLabel(detail.resolution)
    groups.set(label, [...(groups.get(label) ?? []), detail])
  }
  return [...groups].map(([label, group]) => ({
    label,
    rows: group.map((detail) => ({
      next: detail.next,
      badges: badgesOf(detail),
      release: detail.release,
      notes: [
        ...(detail.next === best ? ['recomendada'] : []),
        ...(detail.next === playing ? ['em reprodução'] : []),
      ],
    })),
  }))
}

/** A source in short, for the row of Opções that opens the list: `Fonte 2 ·
 * 1080p · HEVC · 2,8 GB`. */
export function sourceSummary(detail: SourceDetail) {
  const { resolution, codec, hdr, size } = detail
  return [
    sourceNumber(detail.next),
    resolution === undefined ? undefined : resolutionLabel(resolution),
    codec,
    hdr?.[0],
    size === undefined ? undefined : sizeLabel(size),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A source whole, as the notice after a switch names it: its summary, then
 * who lists it. */
export function sourceLabel(detail: SourceDetail) {
  return [sourceSummary(detail), providerLabel(detail)]
    .filter(Boolean)
    .join(' · ')
}

/** The sources a player has: their numbers, and what each is when the server
 * said. */
export type ListedSources = {
  next: number
  sources: readonly number[]
  sourceDetails?: readonly SourceDetail[]
  /** The playing source's audio languages, when the server read only them. */
  audio?: readonly string[]
}

/** What the server said of each source; a server that said nothing gives
 * their numbers. */
export const detailsOf = (source: ListedSources): readonly SourceDetail[] =>
  source.sourceDetails ?? source.sources.map((next) => ({ next }))

/** What the server said of the source playing, or its number. */
const playingDetail = (source: ListedSources): SourceDetail =>
  detailsOf(source).find((d) => d.next === source.next) ?? { next: source.next }

/** The source playing, for the row of Opções. */
export const playingSource = (source: ListedSources) =>
  sourceSummary(playingDetail(source))

/** The source playing whole, for the notice after a switch. */
export const playingSourceLabel = (source: ListedSources) =>
  sourceLabel(playingDetail(source))

/** A language other sources speak, and the best ranked of them. */
export type AudioSource = {
  /** The language, without its region: `pt`. */
  language: string
  /** Its name, as Voz lists it (#3185). */
  label: string
  next: number
}

const AND = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

export { languageBase }

/** The languages a source speaks, by name, then its channels: `Inglês e
 * Português 7.1`. "e", not "·": the file carries both. */
export function spokenLabel(audio: readonly string[] = [], channels?: string) {
  const names = AND.format(
    [...new Set(audio.map(languageBase))].map(languageName),
  )
  return [names, names && channels].filter(Boolean).join(' ') || undefined
}

/** The languages of the source playing (`Inglês`), and for each one it lacks,
 * the best ranked source that has it (#2049). A `blocked` source, by its
 * number, does not count (#3185). */
export function audioSources(
  source: ListedSources,
  tracks?: string[],
  blocked: ReadonlySet<number> = new Set(),
): {
  current?: string
  others: AudioSource[]
} {
  const details = detailsOf(source)
  const playing = details.find((d) => d.next === source.next)
  const heard = tracks ?? playing?.audio ?? source.audio ?? []
  const spoken = heard.map(languageBase)
  const current = spokenLabel(heard)
  const others = new Map<string, AudioSource>()
  for (const detail of [...details].sort((a, b) => a.next - b.next))
    for (const language of (detail.audio ?? []).map(languageBase))
      if (
        detail.next !== source.next &&
        !blocked.has(detail.next) &&
        language &&
        !spoken.includes(language) &&
        !others.has(language)
      )
        others.set(language, {
          language,
          label: languageName(language),
          next: detail.next,
        })
  return { current, others: [...others.values()] }
}

/** The source playing, as Detalhes tells it (#2055): its number, picture and
 * size, who lists it, its release name and its audio, by language (#2097). */
export type PlayingDetails = {
  picture: string
  provider?: string
  release?: string
  audio?: string
}

export function playingDetails(source: ListedSources): PlayingDetails {
  const detail = playingDetail(source)
  const { size, release, channels } = detail
  const picture = [
    sourceNumber(detail.next),
    detail.resolution === undefined
      ? undefined
      : resolutionLabel(detail.resolution),
    detail.codec,
    ...(detail.hdr ?? []),
    size === undefined ? undefined : sizeLabel(size),
  ].filter(Boolean)
  const said = {
    picture: picture.join(' · '),
    provider: providerLabel(detail),
    release,
    audio: spokenLabel(detail.audio ?? source.audio, channels),
  }
  return Object.fromEntries(
    Object.entries(said).filter(([, value]) => value !== undefined),
  ) as PlayingDetails
}
