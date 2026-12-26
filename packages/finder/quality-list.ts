// The lines of Qualidade in the player (#3652, spec #3644): Automática, then
// each quality the title has here. quality-list-golden.json holds the
// examples, which the Android port reads too.

import { languageInWords } from './language-flags.ts'
import {
  resolutionLabel,
  sizeLabel,
  type SourceDetail,
} from './source-details.ts'
import { languageBase, namesLanguage } from './subtitles.ts'

export type QualityLine = {
  /** The height it asks for; none is Automática. */
  quality?: number
  /** `4K`, `1080p`... */
  label: string
  /** Of the source it would open. */
  size?: string
  /** `só em inglês`, or what Automática plays now. */
  note?: string
}

/** What a play asks for. */
export type Asked = {
  /** The quality she picked for the title; none is Automática. */
  picked?: number
  /** She picked it for this very play, whatever language it has. */
  anyAudio?: boolean
  /** The audio languages this play asks for; `original` stands for the
   * title's own. */
  languages: readonly string[]
  original?: readonly string[]
}

export type Qualities = Omit<Asked, 'anyAudio'> & {
  details: readonly SourceDetail[]
  /** The number of the source playing. */
  playing?: number
  /** The sources that do not play here, by number. */
  blocked?: readonly number[]
  /** The most Ajustes lets a play ask for. */
  ceiling: number
}

/** Whether a source speaks a language she asks for; every one does when she
 * asks for none. */
function speaker({ languages, original = [] }: Asked) {
  const asked = languages
    .flatMap((tag) => (tag === 'original' ? original : [tag]))
    .map(languageBase)
  return ({ audio = [] }: SourceDetail) =>
    !asked.length || audio.some((tag) => asked.includes(languageBase(tag)))
}

const AUTOMATIC = 'Automática'

/** While the title opens nobody knows what it has: what she can ask for. */
export const openingQualities = (ceiling: number): QualityLine[] => [
  { label: AUTOMATIC },
  ...[2160, 1080, 720]
    .filter((quality) => quality <= ceiling)
    .map((quality) => ({ quality, label: resolutionLabel(quality) })),
]

export function qualityLines({
  details,
  playing,
  picked,
  blocked = [],
  ceiling,
  ...asked
}: Qualities): QualityLine[] {
  const hers = speaker({ picked, ...asked })
  // One that names no language may have hers (#3778).
  const strangeness = (detail: SourceDetail) => {
    if (hers(detail)) return 0
    return detail.audio?.some(namesLanguage) ? 2 : 1
  }
  const groups = new Map<number, SourceDetail>()
  for (const detail of [...details].sort((a, b) => a.next - b.next)) {
    const { next, resolution, unplayable } = detail
    if (resolution === undefined || resolution > ceiling) continue
    if ((unplayable || blocked.includes(next)) && next !== playing) continue
    const opens = groups.get(resolution)
    if (!opens || strangeness(detail) < strangeness(opens))
      groups.set(resolution, detail)
  }
  const now = details.find((d) => d.next === playing)?.resolution
  return [
    {
      label: AUTOMATIC,
      note:
        picked === undefined && now !== undefined
          ? 'agora em ' + resolutionLabel(now)
          : undefined,
    },
    ...[...groups]
      .sort(([a], [b]) => b - a)
      .map(([quality, opens]) => {
        const other = opens.audio?.find(namesLanguage)
        return {
          quality,
          label: resolutionLabel(quality),
          size: opens.size === undefined ? undefined : sizeLabel(opens.size),
          note:
            other && !hers(opens)
              ? 'só em ' + languageInWords(other)
              : undefined,
        }
      }),
  ]
}

/** What the player says when it plays another quality than the one she picked.
 * `has`: whether the title has that one in a language this play takes, only in
 * another, or not at all. */
export function qualityNotice(
  picked: number | undefined,
  playing: number | undefined,
  has: 'hers' | 'other' | 'none',
) {
  if (picked === undefined || picked === playing) return undefined
  const label = resolutionLabel(picked)
  const why = {
    hers: `Nenhuma fonte em ${label} abriu.`,
    other: `${label} aqui só em outro idioma.`,
    none: `Sem fonte em ${label} aqui.`,
  }[has]
  const now =
    playing === undefined ? 'outra qualidade' : resolutionLabel(playing)
  return `${why} Tocando em ${now}.`
}

/** The files of a play in the order they are tried, each tier whole before
 * the next one. In Automática there is one: by number, but what is known to
 * play by itself goes first, though a late addon numbered it last (#3239).
 * With a quality picked, its files come first, then the next qualities down,
 * then the ones above it; a quality kept from another play goes down before
 * it leaves her language. */
export function fallbackTiers(
  details: readonly SourceDetail[],
  asked: Asked,
): SourceDetail[][] {
  const { picked, anyAudio } = asked
  const hers = speaker(asked)
  function placeOf(detail: SourceDetail) {
    if (picked === undefined) return []
    const { resolution = 0, unplayable } = detail
    if (unplayable) return [Infinity, Infinity]
    const other = Number(!hers(detail))
    const down = resolution > picked ? Infinity : picked - resolution
    return anyAudio ? [down, other] : [other, down]
  }
  const tiers = new Map<string, { place: number[]; files: SourceDetail[] }>()
  for (const detail of details) {
    const place = placeOf(detail)
    const tier = tiers.get(place.join()) ?? { place, files: [] }
    tier.files.push(detail)
    tiers.set(place.join(), tier)
  }
  return [...tiers.values()]
    .sort(({ place: a }, { place: b }) => {
      const at = a.findIndex((part, i) => part !== b[i])
      return at < 0 ? 0 : a[at]! < b[at]! ? -1 : 1
    })
    .map(({ files }) =>
      files.sort(
        (a, b) =>
          Number(b.selfSufficient === true) -
            Number(a.selfSufficient === true) || a.next - b.next,
      ),
    )
}
