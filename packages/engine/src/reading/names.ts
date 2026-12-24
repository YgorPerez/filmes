import type {
  Found,
  PersonName,
  ReadingContext,
  Words,
  ReadField,
  ReadFields,
} from './reader.ts'
import { mergeReadFields } from './merge-fields.ts'

// A Pessoa named in a sentence, as Presentes resolve (`attendees.ts`): by slug, name or nickname, here also without
// accents. A name of more than one Pessoa is never guessed.

/** The longest name at `i`: where it ends and who it may be. */
export const nameAt = (
  words: Words,
  i: number,
  context: ReadingContext,
):
  | { readonly end: number; readonly people: ReadonlyArray<PersonName> }
  | undefined => {
  for (let size = context.longestName; size >= 1; size -= 1) {
    if (!words.span(i, i + size)) continue
    const key = Array.from({ length: size }, (_, at) => words.key(i + at))
    const people = context.people.get(key.join(' '))
    if (people) return { end: i + size, people }
  }
  return undefined
}

/** The item for one Pessoa, or the ambiguity for several. */
export const personFound = (
  people: ReadonlyArray<PersonName>,
  item: (person: PersonName) => Found,
): Found => {
  const [person] = people
  return people.length === 1 && person
    ? item(person)
    : {
        candidates: people.map(({ slug, name }) => ({ id: slug, label: name })),
      }
}

// The Cartaz's Acrescentar on the web (#184): which items of its reading go into the redo request, and how.
// Presentes and Climas are added; a Restrição is added or replaces the same one (the year range as a whole); a step
// of the Painel replaces its slider's, the other sliders kept; a Parecido, or Com fulano's people (#649), replace
// the ones there; a Programa is its Climas and Restrições, each as above (#402). How many films, the Regra and "de"
// are not read from an Acrescentar: their words come back not understood.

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
