// The lines of Qualidade in the player (#3652, spec #3644): Automática, then
// each quality the title has here. quality-list-golden.json holds the
// examples, which the Android port reads too.

import { languageInWords } from './language-flags.ts'
import {
  PROOF_WORDS,
  qualityProof,
  type QualityProof,
} from './quality-proof.ts'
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
  /** The language `só em` names: this playback alone asks for it (#4669). */
  language?: string
  /** What this play knows of it (#4672); none of Automática, nor while the
   * title opens. */
  proof?: QualityProof
}

/** What its row says under the name. */
export const lineNote = ({ note, proof }: QualityLine) =>
  [note, proof && PROOF_WORDS[proof]].filter(Boolean).join(' · ') || undefined

/** What a play asks for. */
export type Asked = {
  /** The quality she picked for the title; none is Automática. */
  picked?: number
  /** She picked it for this very play: the ones above it have an order. */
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
  /** The ones the debrid still prepares, by number. */
  preparing?: readonly number[]
  /** The heights whose picture this play showed. */
  shown?: readonly number[]
  /** The most Ajustes lets a play ask for. */
  ceiling: number
}

/** Whether a source speaks a language she asks for; every one does when she
 * asks for none. */
function speaker({ languages, original = [] }: Asked) {
  // No `flatMap`: the browser of an old TV has none.
  const asked = ([] as string[])
    .concat(...languages.map((tag) => (tag === 'original' ? original : tag)))
    .map(languageBase)
  return ({ audio = [] }: Pick<SourceDetail, 'audio'>) =>
    !asked.length || audio.some((tag) => asked.includes(languageBase(tag)))
}

/** Whether nothing says which language a source has (#3778). */
export const namesNone = ({ audio }: Pick<SourceDetail, 'audio'>) =>
  !audio?.some(namesLanguage)

/** How far a source is from the languages she asks for: 0 has one, 1 names
 * none and may have hers (#3778), 2 names only others. */
function distance(asked: Asked) {
  const hers = speaker(asked)
  return (detail: Pick<SourceDetail, 'audio'>) => {
    if (hers(detail)) return 0
    return namesNone(detail) ? 1 : 2
  }
}

/** The language `só em` names for the `copies` of one quality: none while one
 * has, or may have, a language she asks for. The one that is `heard` now, when
 * a copy has it, needs no other change. */
export function onlyIn(
  copies: readonly SourceDetail[],
  asked: Asked,
  heard?: string,
) {
  const distanceOf = distance(asked)
  if (copies.some((copy) => distanceOf(copy) < 2)) return undefined
  const tags = ([] as string[])
    .concat(...copies.map(({ audio = [] }) => audio))
    .filter(namesLanguage)
  const same = heard && tags.find((tag) => languageBase(tag) === heard)
  return same || tags[0]
}

/** What the row says of it. */
export const onlyInWords = (language: string) =>
  'só em ' + languageInWords(language)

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
  preparing = [],
  shown = [],
  ceiling,
  ...asked
}: Qualities): QualityLine[] {
  const distanceOf = distance({ picked, ...asked })
  const groups = new Map<number, { opens: SourceDetail; copies: number[] }>()
  for (const detail of [...details].sort((a, b) => a.next - b.next)) {
    const { next, resolution, unplayable, camera } = detail
    if (resolution === undefined || resolution > ceiling) continue
    // A recording plays only when she picks it in Fonte (#4331).
    const out = unplayable || camera || blocked.includes(next)
    if (out && next !== playing) continue
    const group = groups.get(resolution)
    if (!group) groups.set(resolution, { opens: detail, copies: [next] })
    else {
      group.copies.push(next)
      if (distanceOf(detail) < distanceOf(group.opens)) group.opens = detail
    }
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
      .map(([quality, { opens, copies }]) => {
        const other =
          distanceOf(opens) === 2 ? opens.audio?.find(namesLanguage) : undefined
        return {
          quality,
          label: resolutionLabel(quality),
          size: opens.size === undefined ? undefined : sizeLabel(opens.size),
          note: other && onlyInWords(other),
          language: other,
          proof: qualityProof(shown.includes(quality), copies, (next) =>
            preparing.includes(next),
          ),
        }
      }),
  ]
}

/** Whether the title has the quality she picked in a language this play takes,
 * only in others, or not at all. One of a source that names no language is not
 * only in another. */
export function qualityHas(details: readonly SourceDetail[], asked: Asked) {
  const files = details.filter(
    (d) => d.resolution === asked.picked && !d.camera,
  )
  if (!files.length) return 'none'
  const distanceOf = distance(asked)
  return files.some((d) => distanceOf(d) < 2) ? 'hers' : 'other'
}

/** What the player says when it plays another quality than the one she picked.
 * `has`: what `qualityHas` says of that one. */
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

/** The quality marked in the list: the one she `picked`, until a higher one is
 * `playing` for want of it and of any below (#4669). What she picked is still
 * what the next play asks for. */
export const qualityShown = (picked?: number, playing = 0) =>
  picked !== undefined && playing > picked ? playing : picked

/** Where a file is in the order of a play with a quality picked, part by part:
 * her language, whether it is ready, the height from the picked one down, then
 * up. None in Automática. */
function placeIn(asked: Asked) {
  const { picked, anyAudio } = asked
  const distanceOf = distance(asked)
  return ({ resolution = 0, ...detail }: PlacedFile) => {
    if (picked === undefined) return []
    if (detail.unplayable) return [Infinity]
    const away = distanceOf(detail)
    const above = resolution > picked
    const down = above ? Infinity : picked - resolution
    return [
      Number(away === 2),
      // What the debrid has to download comes after what is ready in its
      // language, and before any other language (#4669).
      Number(detail.toFetch === true),
      down,
      anyAudio && above ? resolution : 0,
      away,
    ]
  }
}
type PlacedFile = Pick<
  SourceDetail,
  'resolution' | 'audio' | 'unplayable' | 'toFetch'
>

/** Below 0 when `a` has its turn before `b`. */
function before(a: readonly number[], b: readonly number[]) {
  const at = a.findIndex((part, i) => part !== b[i])
  if (at < 0) return 0
  return a[at]! < b[at]! ? -1 : 1
}

/** Whether a file that opened takes the place of the film in play, once she picked
 * a quality over it: when it goes before the film in the order. One above her pick
 * does only over a film in another language; in the film's own, it stays (#4669). */
export function replacesFilm(
  { picked, languages, original }: Asked,
  opened: PlacedFile,
  playing: PlacedFile,
  episode = false,
) {
  if (picked === undefined) return true
  // Keep the current episode until she accepts a different quality.
  if (episode && opened.resolution !== picked) return false
  const placeOf = placeIn({ picked, languages, original })
  // The film is there, however it came to be, and the quality she picked herself is
  // waited for over it.
  const waited = opened.resolution === picked
  const place = placeOf(waited ? { ...opened, toFetch: undefined } : opened)
  const film = placeOf({ ...playing, toFetch: undefined })
  const turn = before(place, film)
  if (turn > 0) return false
  if (waited) return true
  const above = (opened.resolution ?? 0) > picked
  return turn < 0 && !(above && place[0] === film[0])
}

/** Whether the list says enough of a file to leave it out unseen: its height, and
 * a language that is no guess. */
export const wellKnown = (file: SourceDetail) =>
  file.resolution !== undefined &&
  !file.ambiguousAudio &&
  !file.assumedAudio &&
  !namesNone(file)

/** The files of a play in the order they are tried, each tier whole before
 * the next one. In Automática there is one: by number, but what is known to
 * play by itself goes first, though a late addon numbered it last (#3239).
 * With a quality picked, its files come first, then the next qualities down,
 * then the ones above it, all in her language before any in another (#4669).
 * Above one picked for this play the nearest goes first; one kept from another
 * play has no order there. In a height, what names no language comes after
 * hers (#3778). */
export function fallbackTiers(
  details: readonly SourceDetail[],
  asked: Asked,
): SourceDetail[][] {
  const placeOf = placeIn(asked)
  const tiers = new Map<string, { place: number[]; files: SourceDetail[] }>()
  for (const detail of details) {
    const place = placeOf(detail)
    const tier = tiers.get(place.join()) ?? { place, files: [] }
    tier.files.push(detail)
    tiers.set(place.join(), tier)
  }
  return [...tiers.values()]
    .sort((a, b) => before(a.place, b.place))
    .map(({ files }) =>
      files.sort(
        (a, b) =>
          Number(b.selfSufficient === true) -
            Number(a.selfSufficient === true) || a.next - b.next,
      ),
    )
}
