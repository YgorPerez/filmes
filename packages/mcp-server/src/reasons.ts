import {
  toHer,
  toOthers,
  type Billboard,
  type RecommendedFilm,
} from '@filmes/engine'
import { Effect } from 'effect'
import { requestOwner } from './tool.ts'

// The reasons as every tool gives them (#3827): the sentences the Cartaz
// shows (#3826), as many as it shows closed, and how many are left out.
// `verify_answer` accepts each one as it comes.

/** How many a Presente has on each side, for the title and against it. */
const SHOWN = 3

interface ToolReason {
  readonly text: string
  /** It weighs against the title. */
  readonly against?: true
  readonly source?: string
}

export interface ToolReasons {
  readonly reasons: ReadonlyArray<ToolReason>
  /** How many more she has. */
  readonly leftOut: number
}

const limited = (
  all: ReadonlyArray<{
    readonly text: string
    readonly against: boolean
    readonly source: string | null
  }>,
): ToolReasons => {
  const reasons = [false, true].flatMap((side) =>
    all.filter(({ against }) => against === side).slice(0, SHOWN),
  )
  return {
    reasons: reasons.map(({ text, against, source }) => ({
      text,
      ...(against && { against: true as const }),
      ...(source !== null && { source }),
    })),
    leftOut: all.length - reasons.length,
  }
}

type Reasoned = Pick<RecommendedFilm, 'evidence' | 'filmLines' | 'reasons'>

/** `person`'s reasons on a film, to her when she is `you`. */
export const reasonsOn = (
  { evidence, reasons }: Pick<RecommendedFilm, 'evidence' | 'reasons'>,
  person: string,
  you: string | null,
): ToolReasons =>
  limited(
    (reasons[person] ?? []).map(({ text, against, evidence: places }) => {
      const [only, second] = places
      return {
        text: (person === you ? toHer : toOthers)(text),
        against,
        source:
          only !== undefined && second === undefined
            ? (evidence[person]?.[only]?.source ?? null)
            : null,
      }
    }),
  )

/** Who the answer calls "Você"; nobody where the data has no Dono. */
export const you = requestOwner.pipe(
  Effect.map(({ slug }) => slug),
  Effect.orElseSucceed(() => null),
)

/** A Recomendação with each Presente's reasons in place of the Evidências
 * they join. */
export const withReasons = <
  F extends Reasoned,
  O extends { readonly films: ReadonlyArray<F> },
>(
  output: O & { readonly films: ReadonlyArray<F> },
) =>
  Effect.map(you, (slug) => ({
    ...output,
    films: output.films.map(({ evidence, reasons, filmLines, ...film }) => ({
      ...film,
      reasons: Object.keys(reasons).flatMap((person) => {
        const hers = reasonsOn({ evidence, reasons }, person, slug)
        return hers.reasons.length > 0 ? [{ person, ...hers }] : []
      }),
      filmLines: filmLines.map(({ text, source }) => ({
        text,
        ...(source && { source }),
      })),
    })),
  }))

/** A card with each Presente's reasons; in a Session from before their
 * numbers, with the lines it recorded. */
export const cardReasons = <C extends Billboard['films'][number]>(film: C) => {
  const { reasons, lines, rowLine: _, ...card } = film
  return {
    ...card,
    ...(reasons === undefined
      ? {
          lines: lines.map(({ text, people, source, against }) => ({
            text,
            people,
            ...(source !== null && { source }),
            ...(against && { against: true as const }),
          })),
        }
      : {
          reasons: reasons.map(({ person, reasons: hers }) => ({
            person,
            ...limited(hers),
          })),
        }),
  }
}
