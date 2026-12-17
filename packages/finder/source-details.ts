// What the player says of each Fonte de reprodução (#2046, map #2041): the
// server reads it from the addons (`frontend/server/addons/release.ts`) and
// sends it beside the sources' numbers; Opções › Fonte groups it by
// resolution.

import { languageName } from './subtitles.ts'

export type SourceDetail = {
  /** The source's number, as `Source.sources` lists it: its rank. */
  next: number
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
  channels?: string
  seeds?: number
  /** The addons that list it. */
  addons?: string[]
  /** The site an addon found it on. */
  site?: string
}

/** A source as Opções › Fonte lists it. */
export type SourceRow = {
  next: number
  /** What it is, in short: codec, HDR, size, audio, seeders, provider. */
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

function providerLabel({ addons = [], site }: SourceDetail) {
  const names = addons.map((name) => ADDONS[name] ?? name).join(' + ')
  return [names, site].filter(Boolean).join(' · ') || undefined
}

function badgesOf(detail: SourceDetail) {
  const { codec, hdr, size, audio, channels, seeds } = detail
  const badges = [
    codec,
    hdr?.join(' · '),
    size === undefined ? undefined : sizeLabel(size),
    audioLabel(audio, channels),
    seeds === undefined ? undefined : seeds + ' seeds',
    providerLabel(detail),
  ].filter((badge): badge is string => Boolean(badge))
  // A source the server knows nothing of (a configured file) has its number.
  return badges.length || detail.release ? badges : ['Fonte ' + detail.next]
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

/** The source playing, in short, for the row of Opções that opens the list:
 * `1080p · HEVC`. */
export function sourceSummary(detail: SourceDetail) {
  const { resolution, codec, hdr } = detail
  const parts = [
    resolution === undefined ? undefined : resolutionLabel(resolution),
    codec,
    hdr?.[0],
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Fonte ' + detail.next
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

/** The source playing, for the row of Opções. */
export function playingSource(source: ListedSources) {
  const playing = detailsOf(source).find((d) => d.next === source.next)
  return sourceSummary(playing ?? { next: source.next })
}

/** A language other sources speak, and the best ranked of them. */
export type AudioSource = {
  /** The language, without its region: `pt`. */
  language: string
  label: string
  next: number
  /** What that source is, as the row of Opções says it. */
  summary: string
}

const AND = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

const languageOf = (code: string) => code.toLowerCase().split('-')[0] ?? code

/** The audio of the source playing (`Inglês 5.1`), and for each language it
 * lacks, the best ranked source that has it (#2049): what the web offers when
 * the browser cannot switch the file's own tracks. */
export function audioSources(source: ListedSources): {
  current?: string
  others: AudioSource[]
} {
  const details = detailsOf(source)
  const playing = details.find((d) => d.next === source.next)
  const spoken = (playing?.audio ?? source.audio ?? []).map(languageOf)
  // "Português e Inglês": the file carries both; "·" read as a choice.
  const names = AND.format([...new Set(spoken)].map(languageName))
  const current =
    [names, names && playing?.channels].filter(Boolean).join(' ') || undefined
  const others = new Map<string, AudioSource>()
  for (const detail of [...details].sort((a, b) => a.next - b.next))
    for (const language of (detail.audio ?? []).map(languageOf))
      if (!spoken.includes(language) && !others.has(language))
        others.set(language, {
          language,
          label: 'Outras fontes com áudio em ' + languageName(language),
          next: detail.next,
          summary: sourceSummary(detail),
        })
  return { current, others: [...others.values()] }
}

/** The source playing, as Detalhes tells it (#2055): its picture and size,
 * who lists it, its release name and its audio. */
export type PlayingDetails = {
  picture: string
  provider?: string
  release?: string
  audio?: string
}

export function playingDetails(source: ListedSources): PlayingDetails {
  const detail = detailsOf(source).find((d) => d.next === source.next) ?? {
    next: source.next,
  }
  const { size, release, audio, channels } = detail
  const picture = [
    detail.resolution === undefined
      ? undefined
      : resolutionLabel(detail.resolution),
    detail.codec,
    ...(detail.hdr ?? []),
    size === undefined ? undefined : sizeLabel(size),
  ].filter(Boolean)
  const said = {
    picture: picture.length ? picture.join(' · ') : 'Fonte ' + detail.next,
    provider: providerLabel(detail),
    release,
    audio: audioLabel(audio, channels),
  }
  return Object.fromEntries(
    Object.entries(said).filter(([, value]) => value !== undefined),
  ) as PlayingDetails
}
