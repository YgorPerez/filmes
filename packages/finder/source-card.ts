// The card of a Fonte de reprodução in the list (#3645, spec #3644): what
// decides between two of them, in two lines. The number, codec, addons and
// release name are in Detalhes (details-panel.ts). source-card-golden.json
// holds the examples, which the Android port reads too.

import { RECORDING } from './cinema-recording.ts'
import {
  languageInWords,
  languageMark,
  type LanguageMark,
} from './language-flags.ts'
import {
  resolutionLabel,
  sizeLabel,
  sourceNumber,
  type SourceDetail,
} from './source-details.ts'
import { languageBase, namesLanguage } from './subtitles.ts'

/** Whom the card is for. */
export type Listener = {
  /** The profile's audio languages, the first wanted first; `original` stands
   * for the title's own. */
  languages: readonly string[]
  /** The title's original languages, when they are known. */
  original?: readonly string[]
}

export type SourceCard = {
  /** `4K`, `1080p`... */
  quality: string
  hdr?: 'Dolby Vision' | 'HDR'
  size?: string
  /** At most three. */
  languages: LanguageMark[]
  /** How many languages are left out. */
  more?: number
  /** The language is only a guess: the release names none. */
  guessed?: true
  dubbed?: true
  /** `5.1`, `estéreo`... */
  channels?: string
  /** `gravação de cinema`, `recomendada` on the best ranked, `em reprodução` on
   * the one playing. */
  notes: string[]
  /** The whole card in words, for a screen reader. */
  spoken: string
}

const SHOWN = 3
const CHANNELS: Record<string, string> = { '1.0': 'mono', '2.0': 'estéreo' }
const AND = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

/** One tag for each language the card would show apart. */
function distinct(audio: readonly string[]) {
  const marks = new Map<string, string>()
  for (const tag of audio.filter(namesLanguage)) {
    const { code } = languageMark(tag)
    if (!marks.has(code)) marks.set(code, tag)
  }
  return [...marks.values()]
}

/** Every language of a source, one tag each: hers first, in her order; the
 * others as the server lists them. */
export function listedLanguages(
  { audio = [] }: SourceDetail,
  { languages, original = [] }: Listener,
) {
  const hers = languages
    .flatMap((tag) => (tag === 'original' ? original : [tag]))
    .map(languageBase)
  const place = (tag: string) => {
    const at = hers.indexOf(languageBase(tag))
    return at < 0 ? hers.length : at
  }
  return distinct(audio).sort((a, b) => place(a) - place(b))
}

/** Portuguese the source states, shown or left out, on a title known to be
 * made in another language. */
function isDubbed(
  { audio = [], assumedAudio }: SourceDetail,
  { original = [] }: Listener,
) {
  const portuguese = (tag: string) => languageBase(tag) === 'pt'
  const made = original.filter(namesLanguage)
  return (
    !assumedAudio &&
    audio.some(portuguese) &&
    made.length > 0 &&
    !made.some(portuguese)
  )
}

/** With nothing said of a source, only its number tells it from the others. */
function qualityOf({
  next,
  resolution,
  hdr,
  size,
  audio,
  channels,
}: SourceDetail) {
  if (resolution !== undefined) return resolutionLabel(resolution)
  const described = hdr?.length || size || audio?.length || channels
  return described ? 'Qualidade não informada' : sourceNumber(next)
}

function hdrOf({ hdr = [] }: SourceDetail) {
  if (hdr.includes('DV')) return 'Dolby Vision'
  return hdr.length ? 'HDR' : undefined
}

export function sourceCard(
  detail: SourceDetail,
  listener: Listener,
  place: string[] = [],
): SourceCard {
  const notes = detail.camera ? [RECORDING, ...place] : place
  const audio = listedLanguages(detail, listener)
  const shown = audio.slice(0, SHOWN)
  const more = audio.length - shown.length || undefined
  const guessed = (detail.assumedAudio && shown.length > 0) || undefined
  const dubbed = isDubbed(detail, listener) || undefined
  const quality = qualityOf(detail)
  const hdr = hdrOf(detail)
  const size = detail.size === undefined ? undefined : sizeLabel(detail.size)
  const channels =
    detail.channels && (CHANNELS[detail.channels] ?? detail.channels)
  const heard = AND.format([
    ...shown.map(languageInWords),
    ...(more ? ['mais ' + more] : []),
  ])
  return {
    quality,
    hdr,
    size,
    languages: shown.map(languageMark),
    more,
    guessed,
    dubbed,
    channels,
    notes,
    spoken: [
      quality,
      hdr,
      size,
      heard && (guessed ? 'talvez áudio em ' : 'áudio em ') + heard,
      dubbed && 'dublado',
      channels,
      ...notes,
    ]
      .filter(Boolean)
      .join(', '),
  }
}

/** A source as the list shows it. */
export type SourceRow = { next: number; card: SourceCard }
export type SourceGroup = { label: string; rows: SourceRow[] }

/** The sources by resolution, the highest first and the unknown last; in a
 * group, the server's rank. */
export function sourceGroups(
  details: readonly SourceDetail[],
  playing: number,
  listener: Listener,
): SourceGroup[] {
  const best = Math.min(...details.filter((d) => !d.camera).map((d) => d.next))
  const sorted = [...details].sort(
    (a, b) => (b.resolution ?? -1) - (a.resolution ?? -1) || a.next - b.next,
  )
  const groups = new Map<string, SourceRow[]>()
  for (const detail of sorted) {
    const { next } = detail
    const label = resolutionLabel(detail.resolution)
    const notes = [
      ...(next === best ? ['recomendada'] : []),
      ...(next === playing ? ['em reprodução'] : []),
    ]
    const row = { next, card: sourceCard(detail, listener, notes) }
    groups.set(label, [...(groups.get(label) ?? []), row])
  }
  return [...groups].map(([label, rows]) => ({ label, rows }))
}
