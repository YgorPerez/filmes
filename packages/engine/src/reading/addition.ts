// The Cartaz's Acrescentar on the web (#184): which items of its reading
// go into the redo request, and how. Presentes and Climas are added; a
// Restrição is added or replaces the same one (the year range as a whole);
// a step of the Painel replaces its slider's, the other sliders kept;
// a Parecido, or Com fulano's people (#649), replace the ones there; a
// Programa is its Climas and Restrições, each as above (#402). How many
// films, the Regra and "de" are not read from an Acrescentar: their words
// come back not understood.

import { mergeReadFields } from './read-request.ts'
import type { ReadField, ReadFields } from './reader.ts'

/** The kinds of field an Acrescentar applies (`readRequest`'s `fields`). */
export const ADDITION_FIELDS: ReadonlyArray<ReadField> = [
  'attendees',
  'moods',
  'duration',
  'child',
  'year',
  'language',
  'unseen',
  'noSlow',
  'noViolence',
  'noSad',
  'noMoods',
  'onlyMoods',
  'tags',
  'minRating',
  'withPeople',
  'watchlistOnly',
  'similar',
  'preset',
  'panel',
]

/** The redo request `asked` with what an Acrescentar read. */
export const withAddition = <R extends ReadFields>(
  asked: R,
  read: ReadFields,
): R => {
  const year = read.since !== undefined || read.until !== undefined
  return mergeReadFields(
    {
      ...asked,
      ...(year && { since: undefined, until: undefined }),
      ...(read.similar && { similar: undefined }),
      ...(read.withPeople && { withPeople: undefined }),
    },
    read,
  )
}
