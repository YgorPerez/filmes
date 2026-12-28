import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import type { PlaceholderServices } from './placeholder-seasons.ts'
import { searchCatalog, SEARCH_MIN_LENGTH } from './search.ts'
import { searchKey } from './title.ts'
import { isTmdbEntry, oneNamed } from './tmdb-choices.ts'
import { tmdbNumberOf } from './tmdb-credits.ts'

// A person of the Catálogo by name, for Com fulano (#649): the one whose whole name it is (#447), or the search's
// only one. A name of more than one person is never guessed.

export interface NamedPerson {
  readonly id: string
  readonly label: string
}

const QID = /^Q\d+$/u

/** The person `name` names: `null` when none, `undefined` when more than
 * one. */
export const personNamed = (
  name: string,
): Effect.Effect<
  NamedPerson | null | undefined,
  EngineError | SqliteError,
  Sqlite | PlaceholderServices
> =>
  Effect.gen(function* () {
    if (searchKey(name).length < SEARCH_MIN_LENGTH) return null
    // Two are enough to tell one from several: the exact ones come first.
    const asked = { query: name, kinds: ['person'], limit: 2 } as const
    let { people } = yield* searchCatalog({ ...asked, onlyCatalog: true })
    // Someone only TMDB has answers to her whole name, and when the Catálogo
    // has none of it (#3820): a phrase never becomes one by a piece of it.
    if (people.length === 0)
      people = (yield* searchCatalog(asked)).people.filter((one) => one.exact)
    const [first, second] = people
    if (first === undefined) return null
    return second === undefined || (first.exact && !second.exact)
      ? { id: first.id, label: first.label }
      : undefined
  })

/** Each name or id as an id, in order. A name of no person is
 * `unknown_target`; one of several is `invalid_usage`, naming them. */
export const personIds = (
  items: ReadonlyArray<string>,
): Effect.Effect<
  string[],
  EngineError | SqliteError,
  Sqlite | PlaceholderServices
> =>
  Effect.forEach(items, (item) =>
    Effect.gen(function* () {
      const name = item.trim()
      if (QID.test(name) || tmdbNumberOf('person', name) !== undefined)
        return name
      const asked = { query: name, kinds: ['person'] } as const
      // The Catálogo's are asked apart: those only TMDB has, with more titles,
      // would take every place of one search.
      const known = yield* searchCatalog({ ...asked, onlyCatalog: true })
      const all = yield* searchCatalog(asked)
      const people = [
        ...known.people,
        ...all.people.filter(({ id }) => isTmdbEntry(id)),
      ]
      const person = oneNamed(people)
      if (person === null)
        return yield* engineError(
          'unknown_target',
          `'${name}' não está no Catálogo`,
        )
      if (person) return person.id
      return yield* engineError(
        'invalid_usage',
        `'${name}' é mais de uma pessoa do Catálogo: ${people.map((p) => `${p.label} (${p.id})`).join(', ')}; passe o id`,
      )
    }),
  )
