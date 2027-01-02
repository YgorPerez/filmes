/** The subtitles every Finder player chooses from (#1942): the file's own,
 * and the external ones the server found by the file's hash or its title.
 * The Android player follows the same order (TitlePlayback.kt). */

import { languageBase, namesLanguage } from './language-lists.ts'
import { openLocal, type LocalService } from './local-service.ts'

export { languageBase, namesLanguage }

/** Where a subtitle comes from, the most trusted first. */
export type SubtitleOrigin = 'embedded' | 'hash' | 'imdb' | 'translated'

export type SubtitleCandidate = {
  language: string
  origin: SubtitleOrigin
  synced?: boolean
  /** A forced track: only the foreign lines of a dubbed film. */
  forced?: boolean
  label?: string
}

export type SubtitleWish = {
  /** The audio playing, when the player knows it. */
  audio?: string | null
  subtitleLanguage: string
  subtitleFallbacks?: readonly string[]
  /** The profile's default: subtitles only when the audio is in another
   * language. Off, the profile asks for them always. */
  onlyWhenAudioDiffers: boolean
  /** Present only for a title with its own anime audio preference. */
  animeAudio?: string
}

const ORDER: Record<SubtitleOrigin, number> = {
  embedded: 0,
  hash: 1,
  imdb: 2,
  translated: 3,
}
/** An ASS one drawn with its styles starts only when no other does. */
const STYLED = 4

export const brazilian = (tag: string) => /^(?:pt|por)[-_]br$/i.test(tag.trim())

/** Within the requested language, full dialogue first, then the requested
 * Brazilian variant. Stable ties keep the server's release and sync order. */
export function subtitleRank(
  track: Partial<SubtitleCandidate>,
  requested = '',
) {
  const tier = STYLED + 1
  const other = brazilian(requested) && !brazilian(track.language ?? '')
  return (
    (track.origin ? ORDER[track.origin] : STYLED) +
    (other ? tier : 0) +
    (signs(track) ? 2 * tier : 0)
  )
}

/** Fansubs often leave the forced flag unset on signs and lyrics. */
export function signs(track: Partial<SubtitleCandidate>) {
  return (
    track.forced ||
    (!/\b(?:full|dialogues?|di[aá]logos?|complet[ao]s?)\b/i.test(
      track.label ?? '',
    ) &&
      /\b(?:forced|forçad[ao]|signs?|songs?|placas?|letreiros?|m[uú]sicas?|canções|s\s*&\s*s)\b/i.test(
        track.label ?? '',
      ))
  )
}

/** Which subtitle starts showing, or null for none. With the audio in the
 * profile's language, only a forced track, unless the profile asks for
 * subtitles always. Keep language preference ahead of variant and release fit. */
export function chooseSubtitle(
  candidates: readonly (Partial<SubtitleCandidate> & { language: string })[],
  {
    audio,
    subtitleLanguage,
    subtitleFallbacks = [],
    onlyWhenAudioDiffers,
    animeAudio,
  }: SubtitleWish,
): number | null {
  const primary = languageBase(subtitleLanguage)
  const dubbed = Boolean(audio) && languageBase(audio!) === primary
  const anime = animeAudio === 'dubbed' || animeAudio === 'subtitled'
  const onlySigns = dubbed && (anime || onlyWhenAudioDiffers)
  const requested = [subtitleLanguage, ...subtitleFallbacks]
  const languages = requested.map(languageBase)
  const firstLanguage = (full: boolean) =>
    languages.find((code) =>
      candidates.some(
        (track) =>
          (!full || !signs(track)) && languageBase(track.language) === code,
      ),
    )
  const wanted = onlySigns
    ? primary
    : (firstLanguage(true) ?? (anime ? undefined : firstLanguage(false)))
  if (!wanted) return null
  const tag = requested[languages.indexOf(wanted)]
  const inLanguage = candidates
    .map((candidate, index) => ({ candidate, index }))
    .filter(({ candidate }) => languageBase(candidate.language) === wanted)
  const forced = inLanguage.find(({ candidate }) => signs(candidate))
  if (onlySigns) return forced?.index ?? null
  const full = inLanguage
    .filter(({ candidate }) => !signs(candidate))
    .sort(
      (a, b) =>
        subtitleRank(a.candidate, tag) - subtitleRank(b.candidate, tag) ||
        Number(b.candidate.synced ?? false) -
          Number(a.candidate.synced ?? false) ||
        a.index - b.index,
    )
  return full[0]?.index ?? forced?.index ?? null
}

/** An external subtitle as the server lists it. */
export type ExternalSubtitle = {
  id: string
  provider?: string
  release?: string
  fps?: number
  hearingImpaired?: boolean
  url: string
  language: string
  /** `translated`: the server translated an English one (#1944). */
  match: 'hash' | 'imdb' | 'translated'
  /** Found by the title, and made for the release that plays (#3549). */
  sameRelease?: true
  /** What the label says after its name: "traduzida", "em inglês; a
   * tradução volta em 18 de dez." */
  note?: string
  /** Sincronização automática (#2048): `url` serves it aligned to the
   * file, `raw` with the timing it came with. With `raw` alone, its
   * time is a guess: from those of the same kind of release, if they agree
   * (#5461). The audio checks it. */
  synced?: true
  raw?: string
  /** Its time was found for this file before (#5463), and with `synced` too
   * nobody has to check it, until she asks. */
  kept?: true
}

const MATCH_WORD: Record<ExternalSubtitle['match'], string> = {
  hash: 'deste arquivo',
  imdb: 'do título',
  translated: 'traduzida',
}

/** What an external subtitle is (#2047): how it was found, the provider,
 * the release it was made for, whether it is for the hearing impaired, and
 * the server's note. The list puts it under "Português 1". */
export function externalLabel(subtitle: ExternalSubtitle) {
  if (subtitle.provider === 'embedded') return 'embutida'
  const match = MATCH_WORD[subtitle.match]
  // A translation always names DeepL, as the Créditos say it does (#2531).
  const provider =
    subtitle.provider ?? (subtitle.match === 'translated' ? 'DeepL' : undefined)
  return [
    match,
    provider,
    subtitle.release,
    subtitle.hearingImpaired && 'para surdos',
    subtitle.note !== match && subtitle.note,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A subtitle track as the list gets it: `description` is what
 * `externalLabel` says, or "embutida" for the file's own. */
export type ListedTrack = {
  value: string
  language: string
  description: string
  label?: string
  /** How it came, none for an ASS one drawn with its styles. */
  origin?: SubtitleOrigin
  forced?: boolean
  /** The one short note of its line in Legenda (`subtitleNote`);
   * `description` is for Detalhes. */
  short?: string
  /** Who provided it; none for the file's own. */
  provider?: string
}

export type SubtitleSection = {
  name: string
  /** Not one of her languages: under "Outros idiomas", closed. */
  folded: boolean
  entries: { value: string; label: string; note: string }[]
}

const NAMES = new Map<string, Intl.DisplayNames>()
/** The names of the languages in `locale`, made when first asked for: the page
 * of a TV loads this file on browsers from before `Intl.DisplayNames`. */
function namesIn(locale: string) {
  const known =
    NAMES.get(locale) ?? new Intl.DisplayNames([locale], { type: 'language' })
  NAMES.set(locale, known)
  return known
}

/** A language code by its name in Portuguese: `Inglês`. */
export function languageName(code: string) {
  try {
    const name = namesIn('pt-BR').of(code) ?? code
    return name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1)
  } catch {
    return code
  }
}

/** A note without a part that only names the language ("embutida ·
 * Português" under Português): the heading already says it. */
function withoutLanguage(note: string, code: string) {
  if (!code) return note
  const names = [languageName(code), namesIn('en').of(code), code].map((n) =>
    n?.toLocaleLowerCase('pt-BR'),
  )
  return note
    .split(' · ')
    .filter((part) => !names.includes(part.toLocaleLowerCase('pt-BR')))
    .join(' · ')
}

/** The subtitle list grouped by language (#2047): her languages first, in
 * her order, then the others by name, folded; each entry numbered within its
 * language (Português 1, 2…), so no two share a label. */
export function subtitleSections(
  tracks: readonly ListedTrack[],
  languages: readonly string[],
): SubtitleSection[] {
  const hers = languages.map(languageBase)
  const groups = new Map<string, ListedTrack[]>()
  for (const track of tracks) {
    const code = languageBase(track.language) ?? ''
    groups.set(code, [...(groups.get(code) ?? []), track])
  }
  const rank = (code: string) =>
    hers.includes(code) ? hers.indexOf(code) : hers.length
  return [...groups.entries()]
    .map(([code, list]) => {
      const name = code ? languageName(code) : 'Sem idioma'
      return {
        name,
        folded: !hers.includes(code),
        rank: rank(code),
        entries: list.map((track, index) => ({
          value: track.value,
          label: `${name} ${index + 1}`,
          note: withoutLanguage(track.description, code),
        })),
      }
    })
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'pt-BR'))
    .map(({ rank: _rank, ...section }) => section)
}

/** The credit the terms of OpenSubtitles.com ask of a free key wherever
 * its subtitles are picked (map #2650), in its own English wording. The
 * Android panel says the same (PlayerPanel.kt). */
export const OPENSUBTITLES_CREDIT = {
  text: 'Subtitles provided by OpenSubtitles.com',
  url: 'https://opensubtitles.com',
} as const

/** The credit the list owes, or null: OpenSubtitles.com's, when one of
 * its offers is listed. */
export function subtitleCredit(tracks: readonly ListedTrack[]) {
  const listed = tracks.some((track) => track.provider === 'OpenSubtitles')
  return listed ? OPENSUBTITLES_CREDIT : null
}

/** Only the web player receives this. A link or any of its bytes must never
 * be included with the hash sent to the server. */
export type FileEnds = {
  url: string
  head: Uint8Array
  tail: Uint8Array
  size: number
  fetcher: typeof fetch
}
type InspectFile = (file: FileEnds) => void

const CHUNK = 65536

async function range(
  url: string,
  from: number,
  to: number,
  fetcher: typeof fetch,
) {
  const reply = await fetcher(url, {
    headers: { range: `bytes=${from}-${to}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (reply.status !== 206) throw new Error('no range ' + reply.status)
  return { reply, bytes: new Uint8Array(await reply.arrayBuffer()) }
}

function sum(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let total = 0n
  for (let at = 0; at + 8 <= bytes.byteLength; at += 8)
    total += view.getBigUint64(at, true)
  return total
}

/** The OpenSubtitles hash of the file at `url`, read in two ranges (its
 * first and last 64 KiB) from where the player reads it: the local engine's
 * URL for a torrent or a relayed Real-Debrid link, or the link itself. */
export async function fileHash(
  url: string,
  fetcher: typeof fetch = fetch,
  inspect?: InspectFile,
) {
  const head = await range(url, 0, CHUNK - 1, fetcher)
  const size = Number(
    /\/(\d+)$/.exec(head.reply.headers.get('content-range') ?? '')?.[1],
  )
  if (!(size > 0)) throw new Error('size')
  // A file under 64 KiB is read whole at both ends, as OpenSubtitles' own
  // readers do.
  const chunk = Math.min(CHUNK, size)
  const tail = await range(url, size - chunk, size - 1, fetcher)
  // Inspect Matroska chapters and ASS locally, never send file bytes.
  if (inspect && head.bytes[0] === 0x1a)
    inspect({ url, head: head.bytes, tail: tail.bytes, size, fetcher })
  const total =
    BigInt(size) + sum(head.bytes.subarray(0, chunk)) + sum(tail.bytes)
  const hash = total & 0xffffffffffffffffn
  return { hash: hash.toString(16).padStart(16, '0'), size }
}

/** The hash of the file a browser plays from `url` (a Real-Debrid link):
 * through the Motor's relay when this computer has one (#1942: the one path
 * to a source's bytes, the same the thumbnails read), else from the link
 * itself. Playback stays on the link. */
export async function sourceHash(
  url: string,
  motor: () => Promise<LocalService | null>,
  fetcher: typeof fetch = fetch,
  inspect?: InspectFile,
) {
  const service = /^https?:/.test(url) ? await motor().catch(() => null) : null
  if (service) {
    const relayed = await openLocal(service, { url }, fetcher)
      .then((local) => fileHash(local, fetcher, inspect))
      .catch(() => undefined)
    if (relayed) return relayed
  }
  return fileHash(url, fetcher, inspect)
}
