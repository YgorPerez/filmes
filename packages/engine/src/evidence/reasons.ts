import { pyRound } from '../compat/text.ts'
import type { Weights } from '../runtime/EngineError.ts'
import {
  contribution,
  type Evidence,
  type PictureOf,
  type RatedLink,
} from './ruler.ts'
import { ratingText, tenScaleText } from './wording.ts'

// The Motivos [reasons] of one title for one Pessoa, as she reads them (#3825): what her own Notas show ("Você deu
// nota a 6 filmes com Rui Tavares: média 8,9, 1,4 acima da sua média."), the one that counts most first.
//
// The Evidências through one elo [link] are one reason, as they are one count in the utility (#1535). The fields and
// the sentence come out together, and this is the only place that writes the sentence: every client shows `text`. The
// Evidência keeps its own words (`wording.ts`), which a Sessão stores, and a reason with no average turns them to her.
//
// A Sessão has several readers (#3826). It stores the words that name nobody ("deu nota a 6 filmes com Rui Tavares:
// média 8,9, 1,4 acima da própria média"), and `toHer` or `toOthers` makes the sentence for whoever looks.

/** An Evidência under a reason that joins several: "ver de onde vem". */
export interface ReasonDetail {
  readonly text: string
  readonly source: string | null
}

interface NamedTitle {
  readonly id: string
  /** "Cais (2010)". */
  readonly title: string
}

/** What a card shows of a reason (#4527): `PictureOf` with its titles named.
 * The card finds each image by its id. */
export type ReasonPicture =
  | {
      readonly kind: 'person'
      readonly person: string
      readonly titles: ReadonlyArray<NamedTitle>
    }
  | { readonly kind: 'titles'; readonly titles: ReadonlyArray<NamedTitle> }
  | { readonly kind: 'people' }

export interface Reason {
  /** The whole sentence, to her. */
  readonly text: string
  /** It counts against the title. */
  readonly against: boolean
  /** How much it counts for this title, always positive. */
  readonly weight: number
  /** What links the titles, for a reason that comes from her Notas on them. */
  readonly link: Pick<RatedLink, 'link' | 'name'> | null
  /** Her Notas on the titles of the link, on 1 to 10; null with fewer than
   * two, when the sentence names the title instead. */
  readonly rated: {
    readonly count: number
    readonly mean: number
    /** Above her own average, or below it when negative. */
    readonly difference: number
  } | null
  /** Null when it joins several Evidências: each has its own. */
  readonly source: string | null
  readonly details: ReadonlyArray<ReasonDetail>
  /** Null when it is about neither a person nor a title she rated. */
  readonly picture: ReasonPicture | null
}

/** Words as a sentence, with no "de 10" after a Nota. */
const sentence = (words: string): string => {
  const said = words
    .replace(/^((?:você )?deu [\d,]+) de 10 /u, '$1 ')
    .replace(/^([\d.]+ pessoas .+? deram [\d,]+) de 10 /u, '$1 ')
  const start = said.charAt(0).toLocaleUpperCase('pt-BR') + said.slice(1)
  return /[.!?]$/u.test(start) ? start : `${start}.`
}

/** The words, under her name, for another who looks. */
export const toOthers = sentence

/** The words, to her. */
export const toHer = (words: string): string =>
  sentence(
    words
      .replace(/^(deu|disse|escolheu) /u, 'você $1 ')
      .replace(/ da própria média$/u, ' da sua média')
      .replace(/^segundo o Dono, (ama|odeia) /u, 'segundo o Dono, você $1 ')
      .replace(/^está na lista do (?!Finder$)/u, 'está na sua lista do ')
      .replace(
        /^está numa lista importada$/u,
        'está numa lista que você importou',
      )
      .replace(/(, como \d+ \p{L}+ a que) (deu nota alta)/u, '$1 você $2')
      .replace(/(, uma das notas mais altas que) dá/u, '$1 você dá'),
  )

const OF_LINK: Readonly<Record<RatedLink['link'], string>> = {
  cast: 'com',
  series: 'da série',
  tmdbCollection: 'da coleção',
}

const NOUN = { film: 'filmes', show: 'séries', both: 'títulos' } as const

const oneDecimal = (value: number): string => {
  const [whole, tenth = '0'] = ratingText(pyRound(value, 1)).split(',')
  return `${whole},${tenth}`
}

const differenceText = (difference: number): string =>
  `${oneDecimal(Math.abs(difference))} ${difference > 0 ? 'acima' : 'abaixo'} da própria média`

/** "deu nota a 6 filmes com Rui Tavares: média 8,9, 1,4 acima da própria
 * média" */
const averageText = (
  { link, name, titles, count }: RatedLink,
  { mean, difference }: NonNullable<Reason['rated']>,
): string =>
  `deu nota a ${count} ${NOUN[titles]} ${OF_LINK[link]} ${name}: média ${oneDecimal(mean)}, ${differenceText(difference)}`

const averages = (rated: RatedLink | null): Reason['rated'] =>
  rated === null || rated.count < 2
    ? null
    : {
        count: rated.count,
        mean: pyRound(rated.mean * 2, 1),
        difference: pyRound(rated.difference * 2, 1),
      }

/** The one title she rated through the link, by the Evidência that starts
 * from it: another link of the title may have taken that one. */
const onlyText = (
  { link, name, only, mean }: RatedLink,
  members: ReadonlyArray<Evidence>,
): string =>
  members.find((e) => e.kind === 'rating')?.text ??
  `deu ${tenScaleText(mean)} a ${only}, também ${OF_LINK[link]} ${name}`

/** A reason before its picture is read. */
export type PicturedReason = Omit<Reason, 'picture'> &
  Pick<RankedReason, 'picture'>

/** A reason as a Sessão stores it: words that name nobody, and the Evidências
 * it joins. */
export interface RankedReason extends Pick<
  Reason,
  'text' | 'against' | 'weight' | 'link' | 'rated'
> {
  readonly members: ReadonlyArray<Evidence>
  readonly picture: PictureOf | null
}

const POSTERS = 3

/** The titles that speak for the reason's side: her highest Notas, or her
 * lowest when it is against. */
const pictureOf = (
  picture: PictureOf | null,
  against: boolean,
): PictureOf | null => {
  if (picture === null || picture.kind === 'people') return picture
  const { titles } = picture
  return {
    ...picture,
    titles: (against ? titles.toReversed() : titles).slice(0, POSTERS),
  }
}

const rankedReason = (
  members: ReadonlyArray<Evidence>,
  weight: number,
): RankedReason => {
  // The strongest of them, and one that starts from a title before the count
  // of the high Notas, which names none of hers.
  const first = members.find((e) => e.kind !== 'metadata') ?? members[0]!
  const { rated } = first
  const numbers = averages(rated)
  const text = () => {
    if (rated !== null && numbers !== null) return averageText(rated, numbers)
    return rated === null ? first.text : onlyText(rated, members)
  }
  return {
    text: text(),
    against: weight < 0,
    weight: pyRound(Math.abs(weight), 4),
    link: rated && { link: rated.link, name: rated.name },
    rated: numbers,
    picture: pictureOf(first.picture, weight < 0),
    members,
  }
}

/** Where a reason comes from: the Fonte of its one Evidência, or each of the
 * Evidências it joins, in `say`'s words. */
export const reasonOrigin = (
  members: ReadonlyArray<ReasonDetail>,
  say: (words: string) => string,
): Pick<Reason, 'source' | 'details'> =>
  members.length === 1
    ? { source: members[0]!.source, details: [] }
    : {
        source: null,
        details: members.map(({ text, source }) => ({
          text: say(text),
          source,
        })),
      }

/** Whether her average speaks for the side the reason is on. One high Nota
 * among low ones counts for the title, and "1,4 abaixo da sua média" is no
 * reason to like it: such a reason is not said. */
const agrees = ({ against, rated }: RankedReason): boolean =>
  rated === null || (against ? rated.difference < 0 : rated.difference > 0)

/** A Pessoa's reasons from her Evidência on one title, the one that counts
 * most first. Her Já visto is no reason, and neither is what counts nothing. */
export const rankReasons = (
  evidence: ReadonlyArray<Evidence>,
  weights: Pick<Weights, 'strength' | 'utility'>,
): ReadonlyArray<RankedReason> => {
  const size = (e: Evidence) => Math.abs(contribution(e, weights))
  const counted = evidence
    .filter((e) => e.shown && !e.seen && size(e) > 0)
    .sort((a, b) => size(b) - size(a))
  const groups = Map.groupBy(counted, (e) => e.link ?? e)
  return [...groups.values()]
    .map((members) => {
      // As the utility counts an elo: the strongest whole, the others less.
      const weight = members
        .map((e) => contribution(e, weights))
        .reduce((sum, c) => sum + c * weights.utility.same_link_weight)
      return rankedReason(members, weight)
    })
    .filter((reason) => reason.weight > 0 && agrees(reason))
    .sort((a, b) => b.weight - a.weight)
}

/** Her reasons, to her, with what the picture of each shows. */
export const reasonsOf = (
  evidence: ReadonlyArray<Evidence>,
  weights: Pick<Weights, 'strength' | 'utility'>,
): ReadonlyArray<PicturedReason> =>
  rankReasons(evidence, weights).map(({ members, text, ...reason }) => ({
    text: toHer(text),
    ...reason,
    ...reasonOrigin(members, toHer),
  }))
