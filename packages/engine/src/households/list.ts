// The Lista da Casa [household list] (#502): the films a Casa wants to see
// ("queremos ver"). Any member puts a film on it or takes one off: a Dono
// as herself, a Presente through the Link da Sessão with the Session's Dono
// signing (`person` names her). Each entry keeps who put it and when; a
// film already on the list stays as it was. Written in the Casa's own
// document (`list`, `Household.ts`), through `DataStore`.
//
// In a Session of the Casa, each film on the list gets a bonus in the
// Regra's score and the line "na lista da Casa (Iara pôs)"
// (`recommendation/signals/household-list.ts`), and Só das listas keeps it.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { resolvePerson, readPeople } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import type { GitError } from '../data/git.ts'
import {
  readHouseholdFile,
  writeHousehold,
  type Household,
} from './Household.ts'
import { change, requester, visible } from './households.ts'
import { displayTitleSql } from '../catalog/title.ts'

/** A film on the Lista da Casa, as the edges show it. */
export interface HouseholdListFilm {
  /** The IMDb id. */
  readonly film: string
  /** The Catálogo's title, or the id when the film left it. */
  readonly title: string
  readonly year: number | null
  /** Who put it there: her slug and her name. */
  readonly addedBy: string
  readonly addedByName: string
  /** `YYYY-MM-DD`. */
  readonly addedOn: string
}

/** The Lista da Casa, the latest first. */
export interface HouseholdList {
  readonly household: string
  readonly films: ReadonlyArray<HouseholdListFilm>
}

export interface HouseholdListInput {
  readonly household: string
  /** The film's IMDb id. */
  readonly film: string
  /** The member who puts or takes it (slug, name or alias); the request's
   * Dono when absent. A Presente on the Link da Sessão names herself. */
  readonly person?: string
}

type WriteError = EngineError | SqliteError | GitError

/** The member the change is by: `person`, or the Dono. */
const memberOf = (h: Household, dono: Person, person: string | undefined) =>
  Effect.gen(function* () {
    if (person === undefined) return dono
    const found = yield* resolvePerson(person)
    if (!h.members.includes(found.slug))
      return yield* engineError(
        'invalid_usage',
        `${found.name} não está em "${h.name}"`,
        'not_member',
      )
    return found
  })

const listOf = (
  h: Household,
): Effect.Effect<
  HouseholdList,
  EngineError | SqliteError,
  DataStore | Sqlite
> =>
  Effect.gen(function* () {
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT id, ${displayTitleSql('filmes')} AS titulo, ano FROM filmes
          WHERE id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(h.list.map((e) => e.film)),
      ),
    )
    const films = new Map(rows.map((row) => [text(row, 'id'), row]))
    return {
      household: h.slug,
      films: h.list.toReversed().map((e) => {
        const row = films.get(e.film)
        const year = row?.['ano']
        return {
          film: e.film,
          title: row === undefined ? e.film : text(row, 'titulo'),
          year: typeof year === 'number' ? year : null,
          addedBy: e.addedBy,
          addedByName: names.get(e.addedBy) ?? e.addedBy,
          addedOn: e.addedOn,
        }
      }),
    }
  })

/** The Lista da Casa, to a Dono in the Casa. */
export const readHouseholdList = (input: {
  readonly household: string
}): Effect.Effect<
  HouseholdList,
  EngineError | SqliteError,
  DataStore | Sqlite | Run
> =>
  Effect.gen(function* () {
    const dono = yield* requester
    return yield* listOf(yield* visible(input.household, dono))
  })

/** The film must be in the Catálogo. */
const knownFilm = (film: string) =>
  Effect.gen(function* () {
    const row = yield* (yield* Sqlite).read((db) =>
      db.get('SELECT id FROM filmes WHERE id = ?', film),
    )
    if (row === undefined)
      return yield* engineError(
        'unknown_film',
        `nenhum filme '${film}' no Catálogo`,
      )
  })

/** Puts the film on the Lista da Casa, by `person` or the Dono; a film
 * already on it stays as it was. */
export const addToHouseholdList = (
  input: HouseholdListInput,
): Effect.Effect<HouseholdList, WriteError, DataStore | Sqlite | Run> =>
  Effect.gen(function* () {
    yield* knownFilm(input.film)
    const today = (yield* Run).today
    const h = yield* change(
      input.household,
      `listar ${input.film} em`,
      (h, dono) =>
        Effect.gen(function* () {
          const by = yield* memberOf(h, dono, input.person)
          if (h.list.some((e) => e.film === input.film)) return h
          const added: Household = {
            ...h,
            list: [
              ...h.list,
              { film: input.film, addedBy: by.slug, addedOn: today },
            ],
          }
          yield* writeHousehold(added)
          return added
        }),
    )
    return yield* listOf(h)
  })

/** Takes the film off the Lista da Casa, by `person` or the Dono; a film
 * not on it changes nothing. */
export const removeFromHouseholdList = (
  input: HouseholdListInput,
): Effect.Effect<HouseholdList, WriteError, DataStore | Sqlite | Run> =>
  Effect.gen(function* () {
    const h = yield* change(
      input.household,
      `deslistar ${input.film} de`,
      (h, dono) =>
        Effect.gen(function* () {
          yield* memberOf(h, dono, input.person)
          if (!h.list.some((e) => e.film === input.film)) return h
          const removed = {
            ...h,
            list: h.list.filter((e) => e.film !== input.film),
          }
          yield* writeHousehold(removed)
          return removed
        }),
    )
    return yield* listOf(h)
  })

/** The Lista of a Session's Casa, film → who put it there (her name), for
 * the recommendation; empty when the Casa is gone. No member check: the
 * Session already belongs to the Casa. */
export const householdListFilms = (
  household: string,
): Effect.Effect<ReadonlyMap<string, string>, EngineError, DataStore> =>
  Effect.gen(function* () {
    const h = yield* readHouseholdFile(household)
    if (h === null || h.list.length === 0) return new Map()
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    return new Map(
      h.list.map((e) => [e.film, names.get(e.addedBy) ?? e.addedBy] as const),
    )
  })

/** A member who saw a film, and the day of her latest Já visto of it. */
export interface HouseholdSeenBy {
  readonly person: string
  readonly name: string
  /** `YYYY-MM-DD`. */
  readonly date: string
}

/** Most films the search asks about at once. */
const SEEN_FILMS_MAX = 50

/** Which members of the Casa saw some films. */
export interface HouseholdSeen {
  /** The Casa's members, in its order. */
  readonly members: ReadonlyArray<string>
  /** Film → the members with a Já visto of it, in the Casa's order; a
   * film nobody saw is not there. */
  readonly films: Readonly<Record<string, ReadonlyArray<HouseholdSeenBy>>>
}

/** Which members of the Casa saw each of `films` (#1104), for the
 * Queremos ver search to say so before a film goes on the list. To a Dono
 * outside the Casa, it does not exist. */
export const householdSeen = (input: {
  readonly household: string
  readonly films: ReadonlyArray<string>
}): Effect.Effect<
  HouseholdSeen,
  EngineError | SqliteError,
  DataStore | Sqlite | Run
> =>
  Effect.gen(function* () {
    const h = yield* visible(input.household, yield* requester)
    const films = [...new Set(input.films)].slice(0, SEEN_FILMS_MAX)
    if (films.length === 0) return { members: h.members, films: {} }
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT filme_id, pessoa, max(data) AS data FROM ja_vistos
          WHERE filme_id IN (SELECT value FROM json_each(?1))
            AND pessoa IN (SELECT value FROM json_each(?2))
          GROUP BY filme_id, pessoa`,
        JSON.stringify(films),
        JSON.stringify(h.members),
      ),
    )
    const seen: Record<string, HouseholdSeenBy[]> = {}
    for (const row of rows) {
      const film = text(row, 'filme_id')
      const person = text(row, 'pessoa')
      ;(seen[film] ??= []).push({
        person,
        name: names.get(person) ?? person,
        date: text(row, 'data'),
      })
    }
    const order = (p: HouseholdSeenBy) => h.members.indexOf(p.person)
    for (const film of Object.keys(seen))
      seen[film]!.sort((a, b) => order(a) - order(b))
    return { members: h.members, films: seen }
  })
