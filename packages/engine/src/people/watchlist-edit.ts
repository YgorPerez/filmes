// Adding to and removing from the Lista do filmes (#564), one commit each.
// An entry an import brought is that service's: removing it in filmes is
// refused, naming where to remove it.

import { Effect } from 'effect'
import { pyReprStr } from '../compat/text.ts'
import { engineError } from '../runtime/EngineError.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import {
  dateOf,
  invalidUsage,
  required,
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from './actions.ts'
import { targetLabel } from './facts.ts'
import { resolvePerson } from './people.ts'
import type { Person } from './Person.ts'
import {
  FILMES_SOURCE,
  WATCHLIST_SERVICES,
  watchlistId,
  type WatchlistEntry,
} from './watchlist.ts'

export interface WatchlistInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The film's Catalog id (tt...). */
  readonly film: string
}

export interface WatchlistAddInput extends WatchlistInput {
  /** Who puts it there (slug, name, alias or "dono"); the Pessoa herself
   * by default. */
  readonly addedBy?: string
  /** YYYY-MM-DD; today by default. */
  readonly date?: string
}

export interface WatchlistEntryJson extends WatchlistEntry {
  readonly factId: string
}

export interface WatchlistResult {
  readonly person: string
  readonly entry: WatchlistEntryJson
  /** False when the film was on her list already: nothing changed. */
  readonly new: boolean
}

const entryJson = (
  slug: string,
  entry: WatchlistEntry,
): WatchlistEntryJson => ({
  ...entry,
  factId: watchlistId(slug, entry),
})

const filmOf = (film: string) =>
  film.startsWith('tt')
    ? Effect.succeed(film)
    : Effect.fail(
        invalidUsage(`a lista só tem filmes (tt...), não ${pyReprStr(film)}`),
      )

/** Puts the film on the Pessoa's Lista do filmes. A film already there
 * keeps its entry. */
export const watchlistAdd = (
  input: WatchlistAddInput,
): Effect.Effect<WatchlistResult, PersonWriteError, PersonServices> =>
  writePerson(input, `lista ${input.person}: + ${input.film}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const film = yield* filmOf(input.film)
      const there = person.watchlist.find((e) => e.film === film)
      if (there !== undefined)
        return {
          person: person.slug,
          entry: entryJson(person.slug, there),
          new: false,
        }
      const entry: WatchlistEntry = {
        film,
        label: yield* targetLabel(yield* required(db), film),
        date: yield* dateOf(input.date),
        addedBy:
          input.addedBy === undefined
            ? person.slug
            : (yield* resolvePerson(input.addedBy)).slug,
      }
      yield* savePersonAndSync(db, {
        ...person,
        watchlist: [...person.watchlist, entry],
      })
      return {
        person: person.slug,
        entry: entryJson(person.slug, entry),
        new: true,
      }
    }),
  )

/** The service whose imported watchlist has the film, if any. */
const importedFrom = (db: Connection, slug: string, film: string) =>
  Effect.map(
    db.get(
      `SELECT fato_id FROM watchlist WHERE pessoa = ? AND filme_id = ?
         AND fato_id NOT LIKE '${FILMES_SOURCE}:%' ORDER BY data DESC, fato_id`,
      slug,
      film,
    ),
    (row) => {
      if (row === undefined) return undefined
      const id = text(row, 'fato_id')
      return WATCHLIST_SERVICES[id.slice(0, id.indexOf(':'))]
    },
  )

/** Why the film cannot leave her Lista do filmes: another service's list
 * has it, or no list of hers does. */
const notOnList = (db: Connection, person: Person, film: string) =>
  Effect.gen(function* () {
    const service = yield* importedFrom(db, person.slug, film)
    if (service === undefined)
      return yield* engineError(
        'unknown_watchlist',
        `${film} não está na lista do filmes de ${person.name}`,
      )
    return yield* engineError(
      'invalid_usage',
      `${yield* targetLabel(db, film)} está na lista do ${service}: tire o filme de lá`,
      'imported_watchlist',
    )
  })

/** Takes the film off the Pessoa's Lista do filmes. */
export const watchlistRemove = (
  input: WatchlistInput,
): Effect.Effect<WatchlistResult, PersonWriteError, PersonServices> =>
  writePerson(input, `lista ${input.person}: - ${input.film}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const entry = person.watchlist.find((e) => e.film === input.film)
      if (entry === undefined)
        return yield* notOnList(yield* required(db), person, input.film)
      yield* savePersonAndSync(db, {
        ...person,
        watchlist: person.watchlist.filter((e) => e !== entry),
      })
      return {
        person: person.slug,
        entry: entryJson(person.slug, entry),
        new: false,
      }
    }),
  )
