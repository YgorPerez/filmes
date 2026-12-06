// Nada lento [no_slow]: only when the Dono asks, the slow-paced film is out
// (`restricoes/sem_lento.py`, #57). The list is the `slow` group of
// `tag_vetoes.toml`, with the `[tag_vetoes]` minimums: relevance in the Tag
// Genome or users in MovieLens' tags.csv. The same group is a Veto target.

import { Effect } from 'effect'
import {
  pass,
  tagDrop,
  type Constraint,
  type ConstraintModule,
  type ConstraintName,
} from '../constraints.ts'
import { taggedByGroup } from '../vetoes.ts'

export interface NoSlowRequest {
  /** `--sem-lento`. */
  readonly noSlow?: boolean
}

/** The Restrição `name` that takes out the films the tag group `group` of
 * `tag_vetoes.toml` marks, in any genre (also Nada violento's, #539). */
export const tagGroupConstraint = (
  name: ConstraintName,
  group: string,
): Constraint => ({
  name,
  byTag: true,
  toJson: () => ({}),
  stored: () => ({ name }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const marked = yield* taggedByGroup(context.db, group, context.weights)
      return new Map(
        [...films.keys()].map((id) => {
          const tag = marked.get(id)
          return [id, tag === undefined ? pass() : tagDrop(tag)]
        }),
      )
    }),
})

const noSlow = tagGroupConstraint('no_slow', 'slow')

export const noSlowModule: ConstraintModule<NoSlowRequest> = {
  name: 'no_slow',
  read: (request) => Effect.succeed(request.noSlow ? noSlow : undefined),
  label: () => 'nada lento',
}
