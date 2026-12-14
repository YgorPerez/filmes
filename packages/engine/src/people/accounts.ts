// Open sign-up (#497, map #458, ADR 0010): a verified Google login is an
// account, known by Google's `sub`, and Dono of her own Pessoa (`self`).
//
// - A `sub` with an account is that account; the e-mail Google gives now
//   replaces the old one, and the account stays.
// - A new `sub` whose e-mail is a Dono's of before sign-up, or one an admin
//   made Dono (`grantAccess`), links to her Pessoa and keeps the Pessoas of
//   before sign-up (`keeper`), so "Vários Donos" stays as it was for them:
//   every Pessoa no sign-up account has Acesso to (#815). Only while no
//   account is her yet.
// - A new `sub` whose e-mail a Pessoa has otherwise claims her (#518,
//   `claim.ts`): she is the account's own Pessoa, made Dono. Already an
//   account's: `claim`, no account.
// - Any other gets a new Pessoa, named by Google, `owner: true`, with the
//   e-mail. The account takes the slug first, inside users.sqlite's lock, so
//   two sign-ups at once never pick the same one; the file follows, and an
//   account whose file went missing (a crash between the two) gets it back
//   at the next login.

import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import {
  accessOf,
  accountByEmail,
  accountById,
  accountBySub,
  grantRole,
  insertAccount,
  keptBeforeSignUp,
  personTaken,
  readAccounts,
  updateEmail,
  writeAccounts,
  type Account,
  type PersonAccess,
} from '../data/accounts.ts'
import { DataStore } from '../data/DataStore.ts'
import { casefold, personSlug, pyStrip } from '../compat/text.ts'
import { connectionCache } from '../sqlite/pool.ts'
import { Run } from '../runtime/Run.ts'
import { personCreate } from './actions.ts'
import { claimByEmail, finishClaim } from './claim.ts'
import {
  normalizeEmail,
  ownerByEmail,
  personByEmail,
  type PersonLogin,
} from './logins.ts'
import type { Person } from './Person.ts'
import { personFile, readPeople, readPersonBySlug } from './people.ts'

/** What the app keeps of a Google login. */
export interface GoogleIdentity {
  /** Google's own id for the person: what the account is. */
  readonly sub: string
  readonly email: string
  /** Her name on Google, when she shares it. */
  readonly name: string | null
}

export type SignIn =
  | {
      readonly kind: 'account'
      readonly account: string
      /** Her own Pessoa, with the account's e-mail. */
      readonly login: PersonLogin
      /** This login made the account and her Pessoa. */
      readonly created: boolean
    }
  /** A Pessoa already has the e-mail: only a claim gives her an account. */
  | { readonly kind: 'claim' }
  /** This login would make a new account, and the caller allowed none:
   * the sign-ups of her IP this hour (#527). */
  | { readonly kind: 'limited' }

const CLAIM: SignIn = { kind: 'claim' }

export interface SignInOptions {
  /** Whether this login may make a new account and her Pessoa (#527): the
   * login callback says no past `[sign_ups] per_hour_per_ip`. An account
   * that exists, and a Dono of before sign-up, log in all the same. */
  readonly newAccounts?: boolean
}

/** The login of a Pessoa read from her file, if she is Dono. */
const loginOf = (person: Person, email: string): PersonLogin | null =>
  person.owner
    ? { person: person.slug, name: person.name, email, admin: person.admin }
    : null

/** The e-mail's local part as a name (#1109): its dots and underscores
 * are spaces, and each word starts in capital ("nova.pessoa" is "Nova
 * Pessoa"). */
const nameOfEmail = (email: string) =>
  (email.split('@')[0] ?? '')
    .split(/[._\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1))
    .join(' ')

/** The name for her Pessoa: Google's, or her e-mail's local part. */
const baseName = (identity: GoogleIdentity) =>
  pyStrip(identity.name ?? '') || nameOfEmail(identity.email) || 'Pessoa'

/** The `n`th name and slug to try: `Ana`, `ana`; `Ana 2`, `ana-2`. */
const candidate = (base: string, n: number) => {
  const name = n === 1 ? base : `${base} ${n}`
  return { name, slug: personSlug(name) || `pessoa-${n}` }
}

/** The first name and slug no Pessoa and no account has. */
const freeName = (
  base: string,
  people: readonly Person[],
  reserved: (slug: string) => boolean,
) => {
  const names = new Set(
    people.flatMap((p) => [p.slug, p.name, ...p.aliases].map(casefold)),
  )
  const free = (text: string) =>
    casefold(text) !== 'dono' && !names.has(casefold(text))
  for (let n = 1; ; n++) {
    const next = candidate(base, n)
    if (free(next.name) && free(next.slug) && !reserved(next.slug)) return next
  }
}

/** Creates her Pessoa, as Dono, under the slug her account holds. */
const createOwn = (slug: string, identity: GoogleIdentity, email: string) =>
  Effect.gen(function* () {
    const people = yield* readPeople
    const { name } = freeName(baseName(identity), people, () => false)
    yield* personCreate({
      name,
      slug,
      owner: true,
      email,
      author: { name, email },
    })
  })

/** Her Pessoa, created again when the file went missing. */
const ownPerson = (account: Account, identity: GoogleIdentity) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    if ((yield* store.read(personFile(account.person))) === null)
      yield* createOwn(account.person, identity, account.email)
    return yield* readPersonBySlug(account.person)
  })

const signedIn = (
  account: Account,
  person: Person,
  created: boolean,
): SignIn => {
  const login = loginOf(person, account.email)
  return login === null
    ? CLAIM
    : { kind: 'account', account: account.id, login, created }
}

/** A new account, built inside users.sqlite's lock. */
const newAccount = (
  identity: GoogleIdentity,
  email: string,
  today: string,
  person: string,
): Account => ({
  id: randomUUID(),
  googleSub: identity.sub,
  email,
  createdOn: today,
  person,
})

/** The account of a Dono of before sign-up, keeper of every Pessoa no
 * sign-up account has Acesso to. */
const linkOwner = (identity: GoogleIdentity, email: string, slug: string) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const people = (yield* readPeople).map((p) => p.slug)
    const account = yield* writeAccounts((db) => {
      if (personTaken(db, slug) || accountByEmail(db, email) !== null)
        return null
      const created = newAccount(identity, email, today, slug)
      const kept = people.filter(
        (other) => other !== slug && keptBeforeSignUp(db, other),
      )
      insertAccount(db, created, true)
      for (const other of kept) grantRole(db, created.id, other, 'keeper')
      return created
    })
    if (account === null) return CLAIM
    return signedIn(account, yield* readPersonBySlug(slug), false)
  })

/** A new account and her new Pessoa. */
const signUp = (identity: GoogleIdentity, email: string) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const people = yield* readPeople
    const account = yield* writeAccounts((db) => {
      if (accountByEmail(db, email) !== null) return null
      const { slug } = freeName(baseName(identity), people, (s) =>
        personTaken(db, s),
      )
      const created = newAccount(identity, email, today, slug)
      insertAccount(db, created)
      return created
    })
    if (account === null) return CLAIM
    const person = yield* ownPerson(account, identity).pipe(
      Effect.tapError(() =>
        writeAccounts((db) =>
          db.prepare('DELETE FROM accounts WHERE id = ?').run(account.id),
        ),
      ),
    )
    return signedIn(account, person, true)
  })

/** The account of this Google login, made at the first one. */
export const signIn = (
  identity: GoogleIdentity,
  { newAccounts = true }: SignInOptions = {},
) =>
  Effect.gen(function* () {
    const email = normalizeEmail(identity.email)
    const known = yield* readAccounts((db) => accountBySub(db, identity.sub))
    if (known !== null) {
      if (known.email !== email)
        yield* writeAccounts((db) => updateEmail(db, known.id, email))
      const account = yield* readAccounts((db) => accountById(db, known.id))
      if (account === null) return CLAIM
      const person = yield* ownPerson(account, identity)
      return signedIn(account, yield* finishClaim(account, person), false)
    }
    const owner = yield* ownerByEmail(email)
    if (owner !== null) return yield* linkOwner(identity, email, owner.person)
    const found = yield* personByEmail(email)
    if (found === null) {
      if (!newAccounts) return { kind: 'limited' } satisfies SignIn
      return yield* signUp(identity, email)
    }
    const { today } = yield* Run
    const claimed = yield* claimByEmail(
      newAccount(identity, email, today, found.person),
    )
    if (claimed === null) return CLAIM
    return signedIn(claimed, yield* readPersonBySlug(claimed.person), false)
  })

const ownerCache = connectionCache<{
  login: PersonLogin
  file: string | null
}>()

/** The `self` Pessoa of a logged-in account, while she is Dono; null for an
 * account that is not there, or whose Pessoa is gone or not Dono. */
export const accountLogin = (id: string) =>
  Effect.gen(function* () {
    const { cache, version, hit, account } = yield* readAccounts((db) => {
      const state = ownerCache(db)
      const cached = state.cache.get(id, state.version)
      return {
        ...state,
        hit: cached,
        account: cached ? null : accountById(db, id),
      }
    })
    const slug = hit?.login.person ?? account?.person
    const email = hit?.login.email ?? account?.email
    if (!slug || !email) return null
    // Folder documents can change independently of users.sqlite.
    const store = yield* DataStore
    const file = store.fileVersion
      ? yield* store
          .fileVersion(personFile(slug))
          .pipe(Effect.orElseSucceed(() => null))
      : null
    if (store.fileVersion && !file) return null
    if (hit && hit.file === file) return { ...hit.login }
    const person = yield* readPersonBySlug(slug).pipe(
      Effect.orElseSucceed(() => null),
    )
    const login = person === null ? null : loginOf(person, email)
    if (login) cache.set(id, version, { login: { ...login }, file })
    return login
  })

/** The account Google's e-mail names, for a login cookie from before
 * accounts, which kept only the e-mail. */
export const accountIdByEmail = (email: string) =>
  readAccounts((db) => accountByEmail(db, normalizeEmail(email))?.id ?? null)

/** The Pessoas an account may see and edit, `self` first. */
export const accountAccess = (id: string) =>
  readAccounts((db): ReadonlyArray<PersonAccess> => accessOf(db, id))
