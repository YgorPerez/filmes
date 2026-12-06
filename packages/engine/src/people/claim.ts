// Claiming a Pessoa by e-mail (#518, map #458, ADR 0010): a new Google
// login whose verified e-mail is the `email:` of a Pessoa no Conta is yet
// (a guest, someone a Dono described) gets her, not a new empty Pessoa. The
// Conta takes her as `self` in users.sqlite first, inside its lock, so two
// logins never claim her both; then her file becomes Dono (`owner: true`)
// in one store transaction. A file write that fails gives the Conta back;
// a crash between the two is finished by her next login.
//
// Whoever kept her stays `keeper`, so the Sessions they shared keep
// working; she sees them on her page and takes one away.

import { Effect } from 'effect'
import {
  accountByEmail,
  insertAccount,
  personTaken,
  readAccounts,
  writeAccounts,
  type Account,
} from '../data/accounts.ts'
import { dropKeeper, keepersOf } from '../data/keepers.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import { engineError } from '../runtime/EngineError.ts'
import { savePersonAndSync, writePerson } from './actions.ts'
import { normalizeEmail } from './logins.ts'
import type { Person } from './Person.ts'
import { readPeople, readPersonBySlug, resolvePerson } from './people.ts'

/** Her file made Dono, signed by herself. */
const makeOwner = (person: Person, email: string) =>
  writePerson(
    { author: { name: person.name, email } },
    `pessoa reivindicar ${person.slug}`,
    (db) => savePersonAndSync(db, { ...person, owner: true, email }),
  )

/** The Conta `account` (built by the caller) claims the Pessoa `slug`:
 * null when a Conta already is her or has the e-mail. */
export const claimByEmail = (account: Account) =>
  Effect.gen(function* () {
    const claimed = yield* writeAccounts((db) => {
      if (
        personTaken(db, account.person) ||
        accountByEmail(db, account.email) !== null
      )
        return null
      insertAccount(db, account)
      return account
    })
    if (claimed === null) return null
    const person = yield* readPersonBySlug(claimed.person)
    yield* makeOwner(person, claimed.email).pipe(
      Effect.tapError(() =>
        writeAccounts((db) =>
          db.prepare('DELETE FROM accounts WHERE id = ?').run(claimed.id),
        ),
      ),
    )
    return claimed
  })

/** Her own Pessoa at a later login: a claim cut before her file became
 * Dono (the file still has the Conta's e-mail) is finished now. A Pessoa
 * whose access an admin took has no e-mail, and stays out. */
export const finishClaim = (account: Account, person: Person) =>
  Effect.gen(function* () {
    const email = person.email === null ? null : normalizeEmail(person.email)
    if (person.owner || email !== account.email) return person
    yield* makeOwner(person, account.email)
    return yield* readPersonBySlug(person.slug)
  })

/** The Pessoa `name`, when the request's Conta is her: only she sees or
 * removes her keepers. A run with no Conta (a script) sees everything. */
const herself = (name: string) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(name)
    const access = yield* AccountAccess
    if (access !== null && access.self !== person.slug)
      return yield* engineError(
        'invalid_usage',
        'só a própria Pessoa vê e tira quem cuida dela',
      )
    return person
  })

/** A Conta that keeps her, named by its own Pessoa. */
export interface Keeper {
  readonly person: string
  readonly name: string
}

/** The Contas that keep her, for her own page. */
export const personKeepers = (name: string) =>
  Effect.gen(function* () {
    const person = yield* herself(name)
    const slugs = yield* readAccounts((db) => keepersOf(db, person.slug))
    const names = new Map((yield* readPeople).map((p) => [p.slug, p.name]))
    return slugs.map((slug): Keeper => ({
      person: slug,
      name: names.get(slug) ?? slug,
    }))
  })

export interface RemoveKeeperInput {
  /** Herself: slug, name or alias. */
  readonly person: string
  /** The keeping Conta's own Pessoa, by slug. */
  readonly keeper: string
}

/** Takes a keeper's access to her away; `removed` is false when that Conta
 * did not keep her. */
export const removeKeeper = (input: RemoveKeeperInput) =>
  Effect.gen(function* () {
    const person = yield* herself(input.person)
    const removed = yield* writeAccounts((db) =>
      dropKeeper(db, person.slug, input.keeper),
    )
    return { removed }
  })
