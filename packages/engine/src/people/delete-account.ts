// "Excluir minha conta" (#606, LGPD art. 18, research #590): the request's
// Conta deletes herself, at once and without undo.
//
// What goes: her own Pessoa; the Pessoas only she keeps (no other Conta has
// Acesso to them, and none is a Dono); every document under their slug
// (`people/<slug>.md`, `imports/<slug>/...`, her Diário, Listas, Seguir
// and Bloqueios, and any later kind keyed the same way); the Sessions whose
// Dono and Presentes all go. The Seguir and Bloqueios of others on her, the
// Denúncias she made or about her, and the Oculto on her Perfil go too
// (`social/forget.ts`). In a Session
// another Conta sees, each of them becomes "Pessoa excluída"
// (`sessions/anonymise.ts`). Another Pessoa's file that names her by name
// says "Pessoa excluída" instead. The derived database loses their rows in
// the same transaction, and the cache database their stored Notas
// previstas (#1703); users.sqlite loses the Conta, the Acessos, her name
// and e-mail in `changes`, and records the erasure (`data/erasure.ts`).
//
// A Conta of a Dono of before sign-up keeps the Pessoas of before while
// another Dono exists: those are shared with Donos who have not logged in
// yet (#815).
//
// Only on the sqlite store: under the git store every write is a commit
// kept in history (research #590), so it refuses until the cutover. The
// login cookies, MCP grants and the Trakt connection are the app's
// (`auth.sqlite`), which drops them when this succeeds.

import { Clock, Effect } from 'effect'
import { PredictionStore } from '../catalog/PredictionStore.ts'
import { accountById, readAccounts } from '../data/accounts.ts'
import { ENGINE_AUTHOR, DataStore } from '../data/DataStore.ts'
import {
  DELETION_MESSAGE,
  eraseAccountRows,
  scrubWords,
} from '../data/erasure.ts'
import {
  isMapping,
  isSequence,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { anonymiseSession, type Gone } from '../sessions/anonymise.ts'
import { clearSession, syncSession } from '../sessions/database.ts'
import {
  readSessionFile,
  sessionIds,
  sessionRelative,
  SESSIONS_FOLDER,
  writeSession,
} from '../sessions/file.ts'
import { forgetSocial } from '../social/forget.ts'
import { savePersonAndSync } from './actions.ts'
import { dropPeopleRows } from './forget-rows.ts'
import { readPeople } from './people.ts'

/** How long a `VACUUM INTO` copy may still hold her (research #590: the
 * last one that has her goes at most 28 nights after; the screen promises
 * 30 days). */
const BACKUP_DAYS = 30

const MODERATION_FOLDER = 'moderation'

const plusDays = (date: string, days: number) => {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

/** What goes, read for the request's Conta. */
const plan = Effect.gen(function* () {
  const access = yield* AccountAccess
  if ((yield* Environment).dataStore !== 'sqlite')
    return yield* engineError(
      'invalid_usage',
      'A exclusão da conta espera o banco de usuários: no git, cada gravação fica no histórico.',
      'git_store',
    )
  const found =
    access === null
      ? null
      : yield* readAccounts((db) => {
          const account = accountById(db, access.account)
          if (account === null) return null
          const kept = db
            .prepare(
              `SELECT person FROM person_access WHERE account = ?1 AND role = 'keeper'
               AND person NOT IN (SELECT person FROM person_access WHERE account <> ?1)
               ORDER BY person`,
            )
            .all(account.id)
            .map((row) => String(row['person']))
          const beforeSignUp =
            db
              .prepare('SELECT before_sign_up AS b FROM accounts WHERE id = ?')
              .get(account.id)?.['b'] === 1
          return { account, kept, beforeSignUp }
        })
  // No Conta (a script, the Session link), or one users.sqlite lacks.
  if (found === null)
    return yield* engineError(
      'invalid_usage',
      'Só uma Conta logada exclui a si mesma.',
    )
  const { account, kept, beforeSignUp } = found
  const people = yield* readPeople
  const otherOwners = people.some((p) => p.owner && p.slug !== account.person)
  // A Pessoa she keeps goes unless she is a Dono, or she is of before
  // sign-up while another Dono may still log in to keep her.
  const keptGoing =
    beforeSignUp && otherOwners
      ? []
      : people.filter(
          (p) => kept.includes(p.slug) && p.slug !== account.person && !p.owner,
        )
  const self = people.find((p) => p.slug === account.person)
  const gone: Gone[] = [
    { slug: account.person, name: self?.name ?? account.person },
    ...keptGoing.map((p) => ({ slug: p.slug, name: p.name })),
  ]
  const { today } = yield* Run
  return {
    account,
    gone,
    keptGoing: keptGoing.map((p) => p.name),
    backupsUntil: plusDays(today, BACKUP_DAYS),
  }
})

/** What the confirmation screen says before she types her handle. */
export interface AccountDeletion {
  /** Her own Pessoa's slug, which she types to confirm. */
  readonly handle: string
  /** The names of the Pessoas only she keeps, which go with her. */
  readonly people: readonly string[]
  /** Until when the server's backup copies may still have her. */
  readonly backupsUntil: string
}

export const accountDeletion = Effect.map(
  plan,
  ({ account, keptGoing, backupsUntil }): AccountDeletion => ({
    handle: account.person,
    people: keptGoing,
    backupsUntil,
  }),
)

export interface DeleteMyAccountInput {
  /** Her handle, typed: it must be her own Pessoa's slug. */
  readonly confirm: string
}

export interface DeletedAccount {
  /** The Pessoas that went, by slug: hers first. */
  readonly people: readonly string[]
  readonly erasedSessions: readonly string[]
  readonly anonymisedSessions: readonly string[]
  readonly backupsUntil: string
}

/** A document under a slug: `people/<slug>.md`, `imports/<slug>/...`,
 * `diary/<slug>/...`, `lists/<slug>/...`, `follows/<slug>.md`,
 * `blocks/<slug>.md`. The Sessions are not: they go or stay by their
 * Presentes. Nor is Moderação's, filed by id and shared by every Pessoa
 * (`social/forget.ts` takes her out of it). */
const ownedBy = (path: string, slugs: ReadonlySet<string>): boolean => {
  const parts = path.split('/')
  if (parts[0] === SESSIONS_FOLDER || parts[0] === MODERATION_FOLDER)
    return false
  const stem = (parts.at(-1) ?? '').split('.')[0] ?? ''
  return parts.slice(0, -1).some((part) => slugs.has(part)) || slugs.has(stem)
}

const textList = (value: YamlValue | undefined): string[] =>
  isSequence(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : []

/** The Dono and every Presente a Session ever had. */
const sessionPeople = (front: YamlMapping): Set<string> => {
  const people = new Set(textList(front.get('attendees')))
  const owner = front.get('owner')
  if (typeof owner === 'string') people.add(owner)
  const versions = front.get('versions')
  for (const version of isSequence(versions) ? versions : [])
    if (isMapping(version))
      for (const slug of textList(version.get('attendees'))) people.add(slug)
  return people
}

/** Erases or anonymises each Session they were in. */
const sessionsOf = (db: Connection, gone: readonly Gone[], removed: string[]) =>
  Effect.gen(function* () {
    const slugs = new Set(gone.map((p) => p.slug))
    const store = yield* DataStore
    const erased: string[] = []
    const anonymised: string[] = []
    for (const id of yield* sessionIds) {
      const { frontmatter, body } = yield* readSessionFile(id)
      const people = [...sessionPeople(frontmatter)]
      if (!people.some((slug) => slugs.has(slug))) continue
      if (people.every((slug) => slugs.has(slug))) {
        yield* clearSession(db, id)
        yield* store.remove(sessionRelative(id))
        removed.push(sessionRelative(id))
        erased.push(id)
        continue
      }
      const next = anonymiseSession(frontmatter, body, gone)
      yield* writeSession(id, next.front, next.body)
      yield* syncSession(db, id, next.front)
      anonymised.push(id)
    }
    return { erased, anonymised }
  })

/** Deletes the request's Conta; `confirm` must be her handle. */
export const deleteMyAccount = (input: DeleteMyAccountInput) =>
  Effect.gen(function* () {
    const { account, gone, backupsUntil } = yield* plan
    if (input.confirm !== account.person)
      return yield* engineError(
        'invalid_usage',
        `Para excluir, digite ${account.person}.`,
        'wrong_handle',
      )
    const store = yield* DataStore
    const slugs = new Set(gone.map((p) => p.slug))
    const names = gone.map((p) => p.name)
    const removed: string[] = []
    const sessions = yield* store.transaction(
      { author: ENGINE_AUTHOR, message: DELETION_MESSAGE },
      (db) =>
        Effect.gen(function* () {
          for (const path of yield* store.list(''))
            if (ownedBy(path, slugs)) {
              yield* store.remove(path)
              removed.push(path)
            }
          const sessions = yield* sessionsOf(db, gone, removed)
          removed.push(...(yield* forgetSocial(db, slugs, removed)))
          for (const person of yield* readPeople) {
            const body = scrubWords(person.body, names)
            if (body !== person.body)
              yield* savePersonAndSync(db, { ...person, body })
          }
          yield* dropPeopleRows(db, [...slugs])
          return sessions
        }),
    )
    // Her Notas previstas, kept in the cache database outside the store.
    yield* (yield* PredictionStore).forget([...slugs])
    yield* eraseAccountRows({
      account: account.id,
      email: account.email,
      words: [...slugs, ...names],
      people: [...slugs],
      paths: removed,
      at: new Date(yield* Clock.currentTimeMillis).toISOString(),
    })
    return {
      people: [...slugs],
      erasedSessions: sessions.erased,
      anonymisedSessions: sessions.anonymised,
      backupsUntil,
    } satisfies DeletedAccount
  })
