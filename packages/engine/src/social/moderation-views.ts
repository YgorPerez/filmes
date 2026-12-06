// What the Moderação screens read (#604, map #459), beside the writes of
// `moderation.ts`: her Bloqueios with each Pessoa's name (Meu gosto), and
// the Denúncias with the names of who reported and whose the target is
// (the admins' queue in Operações).

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { flags, type Flag, type FlagsInput } from './moderation.ts'
import { readBlocks } from './moderation-data.ts'

/** A Pessoa she blocks, as Meu gosto lists her. */
export interface BlockedPerson {
  readonly handle: string
  readonly name: string
  readonly since: string
}

/** A Denúncia as the admins' queue shows it. */
export interface FlagView extends Flag {
  readonly reporterName: string
  readonly ownerName: string
}

/** Her name, or the slug when her file is gone. */
const nameOf = (slug: string) =>
  readPersonBySlug(slug).pipe(
    Effect.map((person) => person.name),
    Effect.orElseSucceed(() => slug),
  )

/** The Pessoas she blocks, by name; only her own Conta asks. */
export const blocking: Effect.Effect<
  readonly BlockedPerson[],
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const access = yield* AccountAccess
  if (access === null)
    return yield* engineError(
      'invalid_usage',
      'só quem entrou com a própria Conta faz isso',
      'no_account',
    )
  const blocks = yield* readBlocks(access.self)
  const people = yield* Effect.forEach(blocks, (b) =>
    Effect.map(nameOf(b.person), (name) => ({
      handle: b.person,
      name,
      since: b.since,
    })),
  )
  return people.toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
})

/** `flags`, with the names; admins only. */
export const flagQueue = (
  input: FlagsInput,
): Effect.Effect<readonly FlagView[], EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const found = yield* flags(input)
    return yield* Effect.forEach(found, (f) =>
      Effect.gen(function* () {
        return {
          ...f,
          reporterName: yield* nameOf(f.reporter),
          ownerName: yield* nameOf(f.owner),
        }
      }),
    )
  })
