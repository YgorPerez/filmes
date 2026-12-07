// Com fulano [with_person] (#649): "algo do Kubrick", "um com a Fernanda
// Torres". Only the film with one of the people asked passes: a direção,
// roteiro, elenco (any billing, past the first 3 credits too), fotografia or
// produtor edge in `arestas`. A person with none of those edges is
// `unknown_target`. It never relaxes when the list falls short; the Falta
// names the people.
//
// In a Session, like the Parecido (#68): the version stores the people,
// a refazer without `withPeople` keeps them (`inherit`), other people
// replace them and the whole list (`replacesList`: `keep` is ignored, with
// a warning), and `noWithPeople` drops the filter.

import { Effect } from 'effect'
import { listText } from '../../evidence/wording.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { text } from '../../sqlite/row.ts'
import type { Connection } from '../../sqlite/Sqlite.ts'
import { LINK_PREDICATE } from '../../sqlite/vocabulary.ts'
import {
  filmsJson,
  pass,
  type Constraint,
  type ConstraintModule,
  type StoredConstraint,
} from '../constraints.ts'

export interface WithPersonRequest {
  /** The people's Wikidata QIDs; a film with any of them passes. */
  readonly withPeople?: ReadonlyArray<string>
  /** On a refazer: drops the people the Session had. */
  readonly noWithPeople?: boolean
  /** The Session being redone; `noWithPeople` holds only with it. */
  readonly session?: string | null
}

/** The edges that put a person in a film. */
export const PERSON_PREDICATES: ReadonlyArray<string> = [
  LINK_PREDICATE.director,
  LINK_PREDICATE.writer,
  LINK_PREDICATE.cast,
  LINK_PREDICATE.cinematography,
  LINK_PREDICATE.producer,
]

const QID = /^Q\d+$/u

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : []

/** "com Stanley Kubrick". */
export const withPersonLabel = (names: ReadonlyArray<string>): string =>
  `com ${listText(names)}`

/** Each person's label, in the order asked; fails `unknown_target` on one
 * with no person edge in the Catálogo. */
const readNames = (db: Connection, people: ReadonlyArray<string>) =>
  Effect.forEach(people, (id) =>
    Effect.gen(function* () {
      const row = yield* db.get(
        `SELECT e.rotulo FROM entidades e WHERE e.id = ?1 AND EXISTS (
           SELECT 1 FROM arestas a WHERE a.entidade_id = e.id
             AND a.predicado IN (SELECT value FROM json_each(?2)))`,
        id,
        JSON.stringify(PERSON_PREDICATES),
      )
      if (row === undefined)
        return yield* engineError(
          'unknown_target',
          `'${id}' não está no Catálogo`,
        )
      return text(row, 'rotulo')
    }),
  )

const withPerson = (people: ReadonlyArray<string>): Constraint => {
  // The names are known once `evaluate` has read them, as the Parecido's
  // titles are.
  let names: string[] = []
  return {
    name: 'with_person',
    toJson: () => ({ people: [...people], names: [...names] }),
    stored: () => ({
      name: 'with_person',
      people: [...people],
      names: [...names],
    }),
    result: () => ({}),
    replacesList: (stored) => {
      const before = new Set(strings(stored?.['people']))
      return (
        people.length !== before.size || people.some((id) => !before.has(id))
      )
    },
    evaluate: (context, films) =>
      Effect.gen(function* () {
        names = yield* readNames(context.db, people)
        const rows = yield* context.db.all(
          `SELECT DISTINCT filme_id FROM arestas
           WHERE entidade_id IN (SELECT value FROM json_each(?1))
             AND predicado IN (SELECT value FROM json_each(?2))
             AND +filme_id IN (SELECT value FROM json_each(?3))`,
          JSON.stringify(people),
          JSON.stringify(PERSON_PREDICATES),
          filmsJson(films),
        )
        return new Map(rows.map((row) => [text(row, 'filme_id'), pass()]))
      }),
  }
}

const storedPeople = (stored: StoredConstraint | undefined) =>
  strings(stored?.['people'])

export const withPersonModule: ConstraintModule<WithPersonRequest> = {
  name: 'with_person',
  read: (request) =>
    Effect.gen(function* () {
      if (request.noWithPeople) {
        if (!request.session)
          return yield* engineError(
            'invalid_usage',
            'noWithPeople só vale com uma Sessão: tira as pessoas que a Sessão trazia',
          )
        if (request.withPeople?.length)
          return yield* engineError(
            'invalid_usage',
            'withPeople e noWithPeople juntos: escolha um',
          )
        return undefined
      }
      const people = [...new Set(request.withPeople ?? [])]
      const wrong = people.find((id) => !QID.test(id))
      if (wrong !== undefined)
        return yield* engineError(
          'invalid_usage',
          `withPeople leva QIDs do Wikidata (veio '${wrong}')`,
        )
      return people.length > 0 ? withPerson(people) : undefined
    }),
  label: (stored) => {
    const names = strings(stored['names'])
    return withPersonLabel(names.length > 0 ? names : storedPeople(stored))
  },
  inherit: (request, stored) => {
    if (!stored || request.withPeople?.length || request.noWithPeople)
      return request
    const people = storedPeople(stored)
    return people.length > 0 ? { ...request, withPeople: people } : request
  },
}
