// What a Conta sees (#516, map #458, ADR 0010): the Pessoas it has Acesso
// to (`self` or `keeper`), and a Session whose Dono it has Acesso to, or one
// of whose Presentes it is. Anything else answers as if it were not there
// (`unknown_person`, `unknown_session`), so an account never learns that a
// slug or a Session id is taken. A Pessoa a Conta creates is kept by it; a
// guest of the Session link, by the Session Dono's Conta.

import { existsSync } from 'node:fs'
import { Effect } from 'effect'
import {
  accessOf,
  accountById,
  accountByPerson,
  grantRole,
  readAccounts,
  writeAccounts,
} from '../data/accounts.ts'
import { isSequence, type YamlMapping } from '../data/yaml.ts'
import { connectionCache } from '../sqlite/pool.ts'
import { AccountAccess, type Access } from '../runtime/AccountAccess.ts'
import { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'

/** Who the edge says the request is. */
export interface RequestWho {
  /** The Conta's id; `null` sees everything (the Session link). */
  readonly account?: string | null
  /** The logged-in Pessoa: her own Conta, when no `account` is given. */
  readonly owner?: string | null
}

/** users.sqlite's path, while it exists: no file, no Conta yet. */
export const existingUsers = Effect.gen(function* () {
  const env = yield* Environment
  const path = yield* env.path('users').pipe(Effect.orElseSucceed(() => null))
  return path !== null && (yield* Effect.sync(() => existsSync(path)))
})

const accessCache = connectionCache<Access>()

/** The request's Acesso, read once per run: `null` (sees everything) with
 * no Conta, and before users.sqlite exists (no Conta yet). */
export const accessFor = (
  who: RequestWho,
): Effect.Effect<Access | null, EngineError, Environment> =>
  Effect.gen(function* () {
    const { account: id, owner = null } = who
    if (id === null || (id === undefined && owner === null)) return null
    // A Conta the edge names but users.sqlite lacks sees nothing.
    const none: Access | null =
      id === undefined ? null : { account: id, self: '', people: new Set() }
    if (!(yield* existingUsers)) return none
    return yield* readAccounts((db): Access | null => {
      const { cache, version } = accessCache(db)
      const key = id === undefined ? `owner:${owner}` : `account:${id}`
      const hit = cache.get(key, version)
      // seeSession and keepCreated extend the set only for this request.
      if (hit) return { ...hit, people: new Set(hit.people) }
      const account =
        id === undefined
          ? accountByPerson(db, owner ?? '')
          : accountById(db, id)
      if (account === null) return none
      const access = {
        account: account.id,
        self: account.person,
        people: new Set(accessOf(db, account.id).map((a) => a.person)),
      }
      cache.set(key, version, access)
      return { ...access, people: new Set(access.people) }
    })
  })

const textList = (value: unknown): readonly string[] =>
  isSequence(value as never)
    ? (value as readonly unknown[]).filter((v) => typeof v === 'string')
    : []

/** The Session's Dono and Presentes, from its frontmatter. */
const sessionPeople = (front: YamlMapping) => {
  const owner = front.get('owner')
  return {
    owner: typeof owner === 'string' ? owner : null,
    attendees: textList(front.get('attendees')),
  }
}

const sees = (access: Access, front: YamlMapping): boolean => {
  const { owner, attendees } = sessionPeople(front)
  if (attendees.includes(access.self)) return true
  // A Session from before #131 has no Dono: a Presente kept stands in.
  return owner === null
    ? attendees.some((p) => access.people.has(p))
    : access.people.has(owner)
}

/** Whether the request may see the Session, by its frontmatter. */
export const canSeeSession = (front: YamlMapping): Effect.Effect<boolean> =>
  Effect.map(AccountAccess, (access) => access === null || sees(access, front))

/** As `canSeeSession`, for a Session the request goes on to read or
 * change: its Dono and Presentes join what the request sees, so the
 * operation can name them (a Presente that is not hers redoes it too). */
export const seeSession = (front: YamlMapping): Effect.Effect<boolean> =>
  Effect.map(AccountAccess, (access) => {
    if (access === null) return true
    if (!sees(access, front)) return false
    const { owner, attendees } = sessionPeople(front)
    for (const person of [...(owner === null ? [] : [owner]), ...attendees])
      access.people.add(person)
    return true
  })

/** The request's Conta keeps the Pessoa it just created. */
export const keepCreated = (slug: string) =>
  Effect.gen(function* () {
    const access = yield* AccountAccess
    if (access === null) return
    yield* writeAccounts((db) => grantRole(db, access.account, slug, 'keeper'))
    access.people.add(slug)
  })

/** The Conta that is the Pessoa `owner` (a Session's Dono) keeps the
 * Pessoa `slug`: a guest of her Session link. None when she has no Conta. */
export const keepFor = (owner: string | null, slug: string) =>
  Effect.gen(function* () {
    if (owner === null || !(yield* existingUsers)) return
    yield* writeAccounts((db) => {
      const account = accountByPerson(db, owner)
      if (account !== null) grantRole(db, account.id, slug, 'keeper')
    })
  })

/** No Conta keeps a Pessoa taken out: her slug may come back as another. */
export const forgetPerson = (slug: string) =>
  Effect.gen(function* () {
    if (!(yield* existingUsers)) return
    yield* writeAccounts((db) =>
      db.prepare('DELETE FROM person_access WHERE person = ?').run(slug),
    )
  })
