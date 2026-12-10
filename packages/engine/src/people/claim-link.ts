// The Link de reivindicação (#521, map #458, ADR 0010): a keeper hands a
// Pessoa with no Conta over to whoever opens the link and signs in with
// Google. The link is one use, good for `VALID_DAYS` from the day it is
// made, and revocable; making a new one revokes the one before. Only the
// token's hash is kept, in users.sqlite (`claim_links`). The app signs the
// token on top (`frontend/src/platform/claim-link.ts`).
//
// The account that opens it becomes `self` of the Pessoa, who becomes Dono
// with the account's e-mail; her keepers stay keepers. A new Google account
// is made on her. An account that already has a `self` Pessoa moves to her,
// unless its own has Notas; the old one is dropped when nothing names it,
// and kept by the account otherwise.

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import {
  accountByEmail,
  accountByPerson,
  accountBySub,
  insertAccount,
  readAccounts,
  writeAccounts,
  type Account,
} from '../data/accounts.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { savePersonAndSync, writePerson } from './actions.ts'
import type { GoogleIdentity } from './accounts.ts'
import { peopleCounts, personDelete } from './directory.ts'
import { normalizeEmail, personByEmail, type PersonLogin } from './logins.ts'
import { items, type Person, type Section } from './Person.ts'
import { readPersonBySlug, resolvePerson } from './people.ts'

/** How many days a link is good for. */
export const VALID_DAYS = 7

/** Why a link no longer gives the Pessoa. */
export type ClaimLinkClosed = 'unknown' | 'used' | 'expired' | 'revoked'

export interface ClaimLink {
  /** The secret the link carries; shown once, kept only as a hash. */
  readonly token: string
  readonly person: string
  /** The first day it no longer works. */
  readonly expiresOn: string
}

export type ClaimLinkRead =
  | { readonly status: 'valid'; readonly person: string; readonly name: string }
  | { readonly status: ClaimLinkClosed }

export type ClaimByLink =
  | {
      readonly kind: 'account'
      readonly account: string
      /** The claimed Pessoa, now the account's own. */
      readonly login: PersonLogin
    }
  | {
      readonly kind: 'refused'
      /** `has_ratings`: the account's own Pessoa has Notas; `email_taken`:
       * another Pessoa has the Google e-mail. Nothing changed. */
      readonly reason: ClaimLinkClosed | 'has_ratings' | 'email_taken'
    }

/** What a Pessoa's page shows of her links. */
export interface ClaimLinkState {
  /** She has no Conta and is not Dono: a keeper may make a link. */
  readonly claimable: boolean
  /** The newest link still good, if any. */
  readonly live: { readonly expiresOn: string } | null
}

const hashOf = (token: string) =>
  createHash('sha256').update(token).digest('base64url')

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)

interface LinkRow {
  readonly person: string
  readonly expiresOn: string
  readonly used: boolean
  readonly revoked: boolean
}

const linkRow = (db: DatabaseSync, hash: string): LinkRow | null => {
  const row = db
    .prepare(
      'SELECT person, expires_on, used_on, revoked_on FROM claim_links WHERE token_hash = ?',
    )
    .get(hash)
  return row === undefined
    ? null
    : {
        person: String(row['person']),
        expiresOn: String(row['expires_on']),
        used: row['used_on'] !== null,
        revoked: row['revoked_on'] !== null,
      }
}

const statusOf = (
  row: LinkRow | null,
  today: string,
): ClaimLinkClosed | 'valid' => {
  if (row === null) return 'unknown'
  if (row.used) return 'used'
  if (row.revoked) return 'revoked'
  return row.expiresOn <= today ? 'expired' : 'valid'
}

const REVOKE_LIVE =
  'UPDATE claim_links SET revoked_on = ? WHERE person = ? AND used_on IS NULL AND revoked_on IS NULL'

/** A Pessoa that is not the request's own, has no Conta and is not Dono:
 * only she can be handed over. */
const claimable = (input: { readonly person: string }) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const access = yield* AccountAccess
    if (access !== null && access.self === person.slug)
      return yield* engineError(
        'invalid_usage',
        'a própria Pessoa não se entrega por link',
      )
    if (person.owner)
      return yield* engineError(
        'invalid_usage',
        `${person.slug} já entra com a própria conta`,
      )
    return { person, access }
  })

/** A new Link de reivindicação for the Pessoa, by one who keeps her; the
 * one before stops working. */
export const createClaimLink = (input: { readonly person: string }) =>
  Effect.gen(function* () {
    const { person, access } = yield* claimable(input)
    const { today } = yield* Run
    const token = randomBytes(32).toString('base64url')
    const link: ClaimLink = {
      token,
      person: person.slug,
      expiresOn: addDays(today, VALID_DAYS),
    }
    const taken = yield* writeAccounts((db) => {
      if (accountByPerson(db, person.slug) !== null) return true
      db.prepare(REVOKE_LIVE).run(today, person.slug)
      db.prepare(
        'INSERT INTO claim_links VALUES (?, ?, ?, ?, ?, NULL, NULL)',
      ).run(
        hashOf(token),
        person.slug,
        access?.account ?? null,
        today,
        link.expiresOn,
      )
      return false
    })
    if (taken)
      return yield* engineError(
        'invalid_usage',
        `${person.slug} já tem a própria conta`,
      )
    return link
  })

/** Revokes the Pessoa's links still unused; says how many. */
export const revokeClaimLinks = (input: { readonly person: string }) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const { today } = yield* Run
    const revoked = yield* writeAccounts(
      (db) => db.prepare(REVOKE_LIVE).run(today, person.slug).changes,
    )
    return { person: person.slug, revoked: Number(revoked) }
  })

/** Whether the Pessoa can be handed over, and her live link. */
export const claimLinkState = (slug: string) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(slug)
    const { today } = yield* Run
    return yield* readAccounts((db): ClaimLinkState => {
      const row = db
        .prepare(
          'SELECT expires_on FROM claim_links WHERE person = ? AND used_on IS NULL AND revoked_on IS NULL AND expires_on > ? ORDER BY expires_on DESC LIMIT 1',
        )
        .get(person.slug, today)
      return {
        claimable: !person.owner && accountByPerson(db, person.slug) === null,
        live:
          row === undefined ? null : { expiresOn: String(row['expires_on']) },
      }
    })
  })

/** The Pessoa a link gives, or why it gives none. A Pessoa who got a
 * Conta otherwise since counts as used. */
export const readClaimLink = (token: string) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const row = yield* readAccounts((db) => liveLink(db, hashOf(token), today))
    if (typeof row === 'string') return closed(row)
    const person = yield* readPersonBySlug(row.person).pipe(
      Effect.orElseSucceed(() => null),
    )
    return person === null ? closed('unknown') : valid(person.slug, person.name)
  })

const closed = (status: ClaimLinkClosed): ClaimLinkRead => ({ status })
const valid = (person: string, name: string): ClaimLinkRead => ({
  status: 'valid',
  person,
  name,
})

/** The link's row while it still gives its Pessoa, or why not. */
const liveLink = (
  db: DatabaseSync,
  hash: string,
  today: string,
): LinkRow | ClaimLinkClosed => {
  const row = linkRow(db, hash)
  const status = statusOf(row, today)
  if (status !== 'valid' || row === null)
    return status === 'valid' ? 'unknown' : status
  return accountByPerson(db, row.person) === null ? row : 'used'
}

const refused = (
  reason: Extract<ClaimByLink, { kind: 'refused' }>['reason'],
): ClaimByLink => ({ kind: 'refused', reason })

const ITEM_SECTIONS: readonly Section[] = [
  'stated',
  'reports',
  'seen',
  'group_picks',
]

/** Nothing names the Pessoa but her file: no item, import or Nota. */
const isEmpty = (person: Person) =>
  Effect.gen(function* () {
    if (
      person.imports.length > 0 ||
      person.vetoes.length > 0 ||
      person.adjustments.length > 0 ||
      person.settings !== undefined ||
      person.openQuestions.length > 0
    )
      return false
    for (const section of ITEM_SECTIONS)
      if ((yield* items(person, section)).length > 0) return false
    return !(yield* hasRatings(person))
  })

/** Her Notas in force, or any import, which brings them at a rebuild. */
const hasRatings = (person: Person) =>
  Effect.gen(function* () {
    if (person.imports.length > 0) return true
    const counts = yield* peopleCounts
    return (counts.find((c) => c.person === person.slug)?.ratings ?? 0) > 0
  })

/** The account's change in users.sqlite, inside its write lock: the link
 * used, and the account made on the Pessoa or moved to her. */
const takeOver = (
  db: DatabaseSync,
  hash: string,
  today: string,
  next: { known: Account | null; email: string; sub: string; person: string },
): Account | ClaimLinkClosed | 'email_taken' => {
  const row = liveLink(db, hash, today)
  if (typeof row === 'string') return row
  const { known, person } = next
  if (known === null && accountByEmail(db, next.email) !== null)
    return 'email_taken'
  db.prepare('UPDATE claim_links SET used_on = ? WHERE token_hash = ?').run(
    today,
    hash,
  )
  if (known === null) {
    const account: Account = {
      id: randomUUID(),
      googleSub: next.sub,
      email: next.email,
      createdOn: today,
      person,
    }
    insertAccount(db, account)
    return account
  }
  db.prepare('UPDATE accounts SET person = ? WHERE id = ?').run(
    person,
    known.id,
  )
  db.prepare(
    "UPDATE person_access SET role = 'keeper' WHERE account = ? AND person = ?",
  ).run(known.id, known.person)
  db.prepare(
    "INSERT INTO person_access VALUES (?, ?, 'self') ON CONFLICT (person, account) DO UPDATE SET role = 'self'",
  ).run(person, known.id)
  return { ...known, person }
}

/** The Pessoa as Dono with the account's e-mail, in her file. */
const makeOwner = (person: Person, email: string) =>
  writePerson(
    { author: { name: person.name, email } },
    `pessoa reivindicar ${person.slug}`,
    (db) =>
      savePersonAndSync(db, { ...person, owner: true, email, admin: false }),
  )

/** The account's old Pessoa, no longer hers: out when nothing names her,
 * otherwise kept by the account, no longer Dono. */
const leave = (slug: string, email: string) =>
  Effect.gen(function* () {
    const old = yield* readPersonBySlug(slug).pipe(
      Effect.orElseSucceed(() => null),
    )
    if (old === null) return
    const empty = yield* isEmpty(old)
    yield* writePerson(
      { author: { name: old.name, email } },
      `pessoa reivindicar: ${slug} deixa de ser Dono`,
      (db) =>
        savePersonAndSync(db, {
          ...old,
          owner: false,
          email: null,
          admin: false,
        }),
    )
    if (empty) yield* personDelete({ person: slug }).pipe(Effect.ignore)
  })

/** The Google account opens the link: it becomes the Pessoa, as above. */
export const claimByLink = (input: {
  readonly token: string
  readonly identity: GoogleIdentity
}) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const { identity } = input
    const email = normalizeEmail(identity.email)
    const hash = hashOf(input.token)
    const known = yield* readAccounts((db) => accountBySub(db, identity.sub))
    const first = yield* readAccounts((db) => liveLink(db, hash, today))
    if (typeof first === 'string') return refused(first)
    const target = yield* readPersonBySlug(first.person).pipe(
      Effect.orElseSucceed(() => null),
    )
    if (target === null) return refused('unknown')
    if (known === null) {
      const other = yield* personByEmail(email)
      if (other !== null && other.person !== target.slug)
        return refused('email_taken')
    } else {
      const own = yield* readPersonBySlug(known.person).pipe(
        Effect.orElseSucceed(() => null),
      )
      if (own !== null && (yield* hasRatings(own)))
        return refused('has_ratings')
    }
    const taken = yield* writeAccounts((db) =>
      takeOver(db, hash, today, {
        known,
        email,
        sub: identity.sub,
        person: target.slug,
      }),
    )
    if (typeof taken === 'string') return refused(taken)
    yield* makeOwner(target, taken.email)
    if (known !== null) yield* leave(known.person, taken.email)
    return {
      kind: 'account',
      account: taken.id,
      login: {
        person: target.slug,
        name: target.name,
        email: taken.email,
        admin: false,
      },
    } satisfies ClaimByLink
  })
