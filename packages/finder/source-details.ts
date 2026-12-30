// What the player says of each Fonte de reprodução (#2046, map #2041): the
// server reads it from the addons (`frontend/server/addons/release.ts`) and
// sends it beside the sources' numbers; Qualidade › Fonte lists it as cards
// (source-card.ts). Every label here is numbered ("Fonte 2 · 1080p · HEVC · 2,8 GB",
// #2097), and the Android port (SourceDetails.kt) says the same:
// play-labels-golden.json holds the examples both tests read.

import { RECORDING } from './cinema-recording.ts'
import { languageBase, namesLanguage } from './language-lists.ts'
import { languageName } from './subtitles.ts'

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
  /** Opaque reference to the subtitle offers of this source. */
  inline?: string
  codec?: string
  /** The audio's, when the listing names it: only a Relatório de falha says it
   * (#5287). */
  audioCodec?: string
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
  /** Nobody named the language: the server assumed English (#3645). A Dual
   * release that names one is ambiguous, and not assumed. */
  assumedAudio?: true
  channels?: string
  /** The addons that list it. */
  addons?: string[]
  /** Known to play by itself for whoever asks (#3315). */
  selfSufficient?: true
  /** Nothing of the Casa or the device plays it here (#3652): no quality is
   * offered for its sake, and automatic recovery skips it. */
  unplayable?: true
  /** The debrid has to download it before it plays (#4669): the server asks for
   * that, for one file at a time, and no player prepares it beside others. */
  toFetch?: true
  /** The device said that it has no decoder for the picture (#5014): it is tried
   * after all the others. */
  unshown?: true
  /** Whether this file's route offers link conversion, independent of the playing one. */
  converts?: boolean
  /** Whether the network of the device, by the speed it said, carries the file;
   * none when nobody knows (#5448). */
  fits?: boolean
  /** Recorded in a cinema: CAM, telesync or telecine (#3598). */
  camera?: true
}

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

export function sizeLabel(bytes: number) {
  const gb = bytes / 1024 ** 3
  const [amount, unit] = gb >= 1 ? [gb, 'GB'] : [bytes / 1024 ** 2, 'MB']
  const digits = unit === 'GB' ? 1 : 0
  return (
    amount.toLocaleString('pt-BR', { maximumFractionDigits: digits }) +
    ' ' +
    unit
  )
}

export function providerLabel({ addons = [] }: SourceDetail) {
  return addons.map((name) => ADDONS[name] ?? name).join(' + ') || undefined
}

/** A source in short, for the row of Opções that opens the list: `Fonte 2 ·
 * 1080p · HEVC · 2,8 GB`. */
export function sourceSummary(detail: SourceDetail) {
  const { resolution, codec, hdr, size, camera } = detail
  return [
    sourceNumber(detail.next),
    resolution === undefined ? undefined : resolutionLabel(resolution),
    codec,
    hdr?.[0],
    size === undefined ? undefined : sizeLabel(size),
    camera && RECORDING,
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
  /** The title's original languages, when they are known. */
  originalAudio?: readonly string[]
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

let conjunction: Intl.ListFormat | undefined
// The Cast receiver uses sourceSummary on Chromium 68, before ListFormat.
const and = () =>
  (conjunction ??= new Intl.ListFormat('pt-BR', { type: 'conjunction' }))

export { languageBase, namesLanguage }

/** The languages a source speaks, by name: `Inglês e Português`. "e", not
 * "·": the file carries both. */
export const spokenLabel = (audio: readonly string[] = []) =>
  and().format([...new Set(audio.map(languageBase))].map(languageName)) ||
  undefined

export const CAST_HEIGHT = 1080

/** Ten bits a colour, and more frames than level 4.1 has at 1080p. */
const PICTURE =
  /\b(?:10[ .-]?bits?|hi10p?)\b|\b(?:4[89]|50|59|60|120)[ .]?fps\b/i
const SOUND =
  /\b(?:e-?ac-?3|ac-?3|ddp?a?(?=\d|\b)|dd\+|dolby|atmos|true-?hd|dts|flac|opus|mp3|l?pcm)/i

const OTHER_CONTAINER = /\.(?:mkv|webm|mov|avi|m2?ts|m3u8)$/i

/** `convert`: it is outside of that. `ask`: its name does not say enough, and
 * the converted version is safer, where there is one. */
export function castDelivery(
  packed: boolean,
  {
    resolution,
    codec,
    hdr,
    channels,
    audioCodec,
    release = '',
    filename,
    deep,
  }: Partial<
    Pick<
      SourceDetail,
      'resolution' | 'codec' | 'hdr' | 'channels' | 'audioCodec' | 'release'
    >
  > & { filename?: string; deep?: boolean },
  url?: string,
): 'plays' | 'ask' | 'convert' {
  const outside =
    packed ||
    deep ||
    (filename
      ? !/\.(?:mp4|m4v)$/i.test(filename)
      : OTHER_CONTAINER.test(release)) ||
    (url && OTHER_CONTAINER.test(url.split(/[?#]/, 1)[0]!)) ||
    (audioCodec !== undefined && audioCodec !== 'AAC') ||
    (resolution || 0) > CAST_HEIGHT ||
    (codec ?? 'H.264') !== 'H.264' ||
    Boolean(hdr?.length) ||
    (channels ?? '2.0') !== '2.0' ||
    PICTURE.test(release) ||
    SOUND.test(release)
  if (outside) return 'convert'
  const says =
    codec && resolution && (audioCodec === 'AAC' || /\baac/i.test(release))
  return says ? 'plays' : 'ask'
}
