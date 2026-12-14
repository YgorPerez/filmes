// "Só eu" on a Sessão's watch (map #1740): each Presente may keep her watch
// of a Sessão's film to herself. It is kept in her own file
// (`hidden_sessions:`), never in the Sessão's, which the other Presentes
// share: her Fatos of that Sessão turn private (`private_facts`), so her
// Histórico shows it to her alone, it leaves the Feed and her public
// Estatísticas, and she leaves the others' "com quem".

import { Effect } from 'effect'
import type { Author } from '../data/DataStore.ts'
import {
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
} from '../people/actions.ts'
import { resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import { engineError } from '../runtime/EngineError.ts'
import { ownWatch } from './history.ts'

export interface SessionWatchPrivacyInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The Histórico item's id: a watch whose source is a Sessão. */
  readonly id: string
  /** "Só eu" on (`true`) or off. */
  readonly private: boolean
  /** Who asked: the commit's author. */
  readonly author?: Author
}

export interface SessionWatchPrivacyResult {
  readonly person: string
  readonly id: string
  readonly private: boolean
  /** Whether anything changed. */
  readonly new: boolean
}

/** Marks her watch of a Sessão "só eu", or public again. A watch that is
 * not hers, or not a Sessão's, is `not_found`; only she decides
 * (`not_self`). */
export const sessionWatchPrivacy = (
  input: SessionWatchPrivacyInput,
): Effect.Effect<SessionWatchPrivacyResult, PersonWriteError, PersonServices> =>
  Effect.gen(function* () {
    const found = yield* resolvePerson(input.person)
    const access = yield* AccountAccess
    if (access !== null && access.self !== found.slug)
      return yield* engineError(
        'invalid_usage',
        'só a própria Pessoa decide quem vê a vez dela',
        'not_self',
      )
    const watch = yield* ownWatch(found.slug, input.id)
    const session = watch?.source.session ?? null
    if (watch === null || watch.source.kind !== 'session' || session === null)
      return yield* engineError(
        'not_found',
        `nenhuma vez de Sessão de ${found.name} tem o id '${input.id}'`,
      )
    const result = { person: found.slug, id: input.id, private: input.private }
    return yield* writePerson(
      input,
      `pessoa historico ${found.slug}: ${input.private ? 'só eu' : 'pública'} a vez de uma Sessão`,
      (db) =>
        Effect.gen(function* () {
          const person = yield* resolvePerson(found.slug)
          const hidden = person.hiddenSessions ?? []
          if (hidden.includes(session) === input.private)
            return { ...result, new: false }
          const next = input.private
            ? [...hidden, session]
            : hidden.filter((id) => id !== session)
          yield* savePersonAndSync(db, withHidden(person, next))
          return { ...result, new: true }
        }),
    )
  })

/** Her file with these Sessões hidden; the key out when none. */
const withHidden = (person: Person, hidden: readonly string[]): Person => {
  const { hiddenSessions: _old, ...rest } = person
  return hidden.length === 0 ? rest : { ...rest, hiddenSessions: hidden }
}
