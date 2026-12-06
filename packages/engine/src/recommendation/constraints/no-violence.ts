// Nada violento [no_violence]: only when the Dono asks, the violent film is
// out (#539). The list is the `violent` group of `tag_vetoes.toml`, with the
// `[tag_vetoes]` minimums, as Nada lento's. The same group is a Veto target.

import { Effect } from 'effect'
import type { ConstraintModule } from '../constraints.ts'
import { tagGroupConstraint } from './no-slow.ts'

export interface NoViolenceRequest {
  /** "nada violento", "sem tiroteio". */
  readonly noViolence?: boolean
}

const noViolence = tagGroupConstraint('no_violence', 'violent')

export const noViolenceModule: ConstraintModule<NoViolenceRequest> = {
  name: 'no_violence',
  read: (request) =>
    Effect.succeed(request.noViolence ? noViolence : undefined),
  label: () => 'nada violento',
}
