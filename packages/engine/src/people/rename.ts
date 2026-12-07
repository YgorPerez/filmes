// "Mudar nome" (#926, map #919): the name a Pessoa goes by, the one the
// Sessões, the Cartaz, her Perfil and the Fonte of her imports ("Trakt de
// <nome>") say. Sign-up gives her Google's name, or her e-mail's local
// part when Google has none; she changes it on Meu gosto or in the Guia de
// início. The slug stays: it is in her files' paths, her Sessões' ids and
// her Perfil's address.
//
// Only her own Conta renames her, as only she opens or closes her Perfil.
// The name follows the rules of a new one: not empty, at most 40 letters,
// not "dono", and no other Pessoa's slug, name or alias. Her imports'
// Fatos are loaded again, so their Fonte carries the new name.

import { Effect } from 'effect'
import { casefold, pyStrip } from '../compat/text.ts'
import { loadLetterboxd } from '../imports/letterboxd.ts'
import { reloadPersonImdb } from '../imports/imdb.ts'
import { reloadPersonSimkl } from '../imports/simkl.ts'
import { reloadPersonTrakt, requireImportTables } from '../imports/trakt.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import { engineError } from '../runtime/EngineError.ts'
import {
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from './actions.ts'
import { readPeople, resolvePerson } from './people.ts'

/** The longest name, as a guest's from the Session's link. */
export const NAME_MAX = 40

export interface PersonRenameInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The new name, as typed. */
  readonly name: string
}

export interface PersonRenameResult {
  readonly person: string
  readonly name: string
  /** The file changed. */
  readonly new: boolean
}

const refused = (
  message: string,
  reason: 'name_required' | 'name_too_long' | 'name_taken' | 'reserved_name',
) => Effect.fail(engineError('invalid_usage', message, reason))

/** The name as typed, one space between words; refused when empty or too
 * long. */
const nameOf = (typed: string) => {
  const name = pyStrip(typed).replace(/\s+/gu, ' ')
  if (name === '') return refused('diga o nome', 'name_required')
  if (name.length > NAME_MAX)
    return refused(`o nome tem mais de ${NAME_MAX} letras`, 'name_too_long')
  if (casefold(name) === 'dono')
    return refused("'dono' é reservado para achar o Dono", 'reserved_name')
  return Effect.succeed(name)
}

/** Fails when another Pessoa answers to the name: a request by it would
 * no longer know whom it means. Her own slug and aliases are hers. */
const nameFreeFor = (slug: string, name: string) =>
  Effect.gen(function* () {
    const holder = (yield* readPeople).find(
      (p) =>
        p.slug !== slug &&
        [p.slug, p.name, ...p.aliases].some(
          (n) => casefold(n) === casefold(name),
        ),
    )
    if (holder !== undefined)
      return yield* refused(
        `já existe uma Pessoa chamada '${name}'`,
        'name_taken',
      )
  })

/** Changes the name she goes by; the slug stays. */
export const personRename = (
  input: PersonRenameInput,
): Effect.Effect<PersonRenameResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const name = yield* nameOf(input.name)
    return yield* writePerson(
      input,
      `pessoa nome ${input.person}: ${name}`,
      (db) =>
        Effect.gen(function* () {
          const person = yield* resolvePerson(input.person)
          const access = yield* AccountAccess
          if (access !== null && access.self !== person.slug)
            return yield* engineError(
              'invalid_usage',
              'só a própria Pessoa muda o nome dela',
              'not_self',
            )
          const result = { person: person.slug, name }
          if (person.name === name) return { ...result, new: false }
          yield* nameFreeFor(person.slug, name)
          const renamed = { ...person, name }
          yield* savePersonAndSync(db, renamed)
          if (db !== null && renamed.imports.length > 0) {
            yield* requireImportTables(db)
            yield* loadLetterboxd(db)
            yield* reloadPersonTrakt(db, renamed)
            yield* reloadPersonImdb(db, renamed)
            yield* reloadPersonSimkl(db, renamed)
          }
          return { ...result, new: true }
        }),
    )
  })
