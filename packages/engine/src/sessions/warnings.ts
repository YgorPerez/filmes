// The Recomendação's warnings on the Cartaz (#550, map #454): the version
// of the Session keeps them and the Cartaz says them in its top strip while
// the Session is open, so a Veto the request lifted (#436), a Clima outside
// the vocabulary or of popularity, or a source without its key does not
// reach only the chat. A kept film that left is in `dropped` and a short
// Parecido in the Falta, so neither repeats here.

import { Schema } from 'effect'
import { isShortSimilarWarning } from '../recommendation/constraints/similar.ts'
import { isKeptWarning } from '../recommendation/kept.ts'

/** The warnings a version stores: each once, in order, without the ones
 * the Session says elsewhere. */
export const versionWarnings = (
  warnings: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  [...new Set(warnings)].filter(
    (warning) => !isKeptWarning(warning) && !isShortSimilarWarning(warning),
  )

const isStoredWarnings = Schema.is(Schema.Array(Schema.String))

/** Reads the warnings of a stored version; none in an older one. */
export const storedWarnings = (value: unknown): ReadonlyArray<string> =>
  isStoredWarnings(value) ? versionWarnings(value) : []
