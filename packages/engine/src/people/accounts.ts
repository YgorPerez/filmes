import type { ThemePreference } from './audio-profile.ts'
import {
  personFile,
  readVisiblePeople,
  takenSlugs,
  hasContent,
  resolvePerson,
  canSeeSession,
  PEOPLE_FOLDER,
  readPerson,
  readPersonBySlug,
  readPeople,
} from './people.ts'
import { existsSync } from 'node:fs'
import { Effect, Clock } from 'effect'
import {
  DataStore,
  isDeletedSlug,
  accountByEmail,
  accountByPerson,
  accountBySub,
  insertAccount,
  readAccounts,
  writeAccounts,
  type Account,
  personTaken,
  accessOf,
  accountById,
  grantRole,
  keptBeforeSignUp,
  updateEmail,
  type PersonAccess,
  ENGINE_AUTHOR,
  DELETION_MESSAGE,
  accountsWithin,
  emptyWal,
  eraseAccountRows,
  erasePeople,
  eraseWithin,
  scrubWords,
} from '../data/DataStore.ts'
import {
  engineError,
  type EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import { AccountAccess, ownSignIn, Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import {
  dropKeeper,
  keepersOf,
  isMapping,
  isSequence,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  readAnySession,
  readSessionFile,
  sessionIds,
  sessionRelative,
  SESSIONS_FOLDER,
  writeSession,
} from '../sessions/file.ts'
import {
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
  savePersonAndSync,
  personCreate,
} from './actions.ts'
import { ownRatingCounts } from './facts.ts'
import { consentMissing } from './consent.ts'
import { noticeOf, type FailureNotice } from '../failures/choice.ts'
import { forgetReports } from '../failures/reports.ts'
import { secondOf, titlesSql } from '../catalog/title.ts'
import type { Person } from './Person.ts'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { casefold, personSlug, pyStrip } from '../compat/text.ts'
import { connectionCache } from '../sqlite/pool.ts'
import { PredictionStore } from '../catalog/predicted.ts'
import { anonymiseSession, type Gone } from '../sessions/history.ts'
import { clearSession, syncSession } from '../sessions/facts.ts'
import {
  closeUnownedHouseholds,
  forgetSocial,
  underModeration,
} from '../social/moderation.ts'
import { dropInvite } from '../social/friend-invite.ts'
import { readPublicComments } from '../social/comments.ts'
import { householdsAround } from '../households/Household.ts'
import { pinSalt } from '../households/pin-salt.ts'
import { addDays } from '../compat/days.ts'

// What the app's Pessoas screens show beyond a Pessoa's own file (#273): how much the filmes knows of each one (her
// Notas, her Vetos), the Sessões she was in with her reaction to each, and taking out a Pessoa made by mistake.
//
// Taking a Pessoa out removes her file and her rows only when nothing else in filmes-dados names her: no Session
// lists her among the Presentes and no import holds her history. Otherwise the file stays: a Session's Feedback or
// an import read back by a rebuild would name a Pessoa that is gone. A Dono keeps her file too: her access comes
// off first.

/** How much the filmes knows of one Pessoa, for the list's rows. */
export interface PersonCounts {
  readonly person: string
  /** Her Notas on her scale (`ownRatingCount`), the one count every
   * screen shows (#923); null without a database. */
  readonly ratings: number | null
  readonly vetoes: number
  /** Fewer Notas on her scale than `[rating_percentile] min_ratings`:
   * the app calls her to the rating mode (#571); null without a
   * database. */
  readonly fewRatings: boolean | null
}

/** The database when it exists, else null: the counts read it only then. */
const readIfBuilt = <A>(
  use: (db: Connection) => Effect.Effect<A, SqliteError>,
): Effect.Effect<
  A | null,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> =>
  Effect.gen(function* () {
    const path = yield* (yield* Environment).path('database')
    if (!(yield* Effect.sync(() => existsSync(path)))) return null
    return yield* (yield* Sqlite).read(use)
  })

/** Every Pessoa's Notas and Vetos, by file name, as `readVisiblePeople`. */
export const peopleCounts: Effect.Effect<
  ReadonlyArray<PersonCounts>,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.gen(function* () {
  const people = yield* readVisiblePeople
  const { weights } = yield* Environment
  const counts = yield* readIfBuilt((db) => ownRatingCounts(db))
  const needed = weights.rating_percentile.min_ratings
  return people.map((p) => ({
    person: p.slug,
    ratings: counts === null ? null : (counts.get(p.slug) ?? 0),
    vetoes: p.vetoes.length,
    fewRatings: counts === null ? null : (counts.get(p.slug) ?? 0) < needed,
  }))
})

/** A Session the Pessoa was in, the latest first. */
export interface PersonSession {
  readonly id: string
  readonly date: string
  /** The film the Feedback chose, or null (open, or "não vimos nada");
   * its title is null when the Catálogo does not have it (#1034). */
  readonly chosen: {
    readonly id: string
    readonly title: string | null
    readonly secondTitle?: string
  } | null
  /** Her reaction to it, from 0 to 1, as the Satisfação reads it; null
   * when she gave none. */
  readonly reaction: number | null
}

/** The Sessions a Pessoa was in and how she came out of them. */
export interface PersonSessions {
  /** How many Sessions list her among the Presentes. */
  readonly total: number
  /** The latest ones, at most `limit`. */
  readonly recent: ReadonlyArray<PersonSession>
  /** The mean of her reactions over the latest `[satisfaction] window`
   * Sessions she reacted in, and how many those are; null with none. */
  readonly satisfaction: {
    readonly value: number
    readonly sessions: number
  } | null
}

const NO_SESSIONS: PersonSessions = {
  total: 0,
  recent: [],
  satisfaction: null,
}

/** The Sessions the Pessoa (slug, name or alias) was in, from the
 * database: the latest `limit`, with her reaction to each, and her recent
 * Satisfação. Without a database, none. */
export const personSessions = (
  name: string,
  limit = 3,
): Effect.Effect<
  PersonSessions,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(name)
    const { weights } = yield* Environment
    const found = yield* readIfBuilt((db) =>
      Effect.gen(function* () {
        const rows = yield* db.all(
          `SELECT s.id, s.data, s.escolhido, ${titlesSql('f')},
                  (SELECT AVG(r.valor) FROM reacoes r
                   WHERE r.sessao = s.id AND r.pessoa = p.pessoa) AS reacao
           FROM sessoes s
           JOIN sessao_presentes p ON p.sessao = s.id
           LEFT JOIN filmes f ON f.id = s.escolhido
           WHERE p.pessoa = ?
           ORDER BY s.data DESC, s.id DESC`,
          slug,
        )
        const sessions = rows.map((row): PersonSession => ({
          id: text(row, 'id'),
          date: text(row, 'data'),
          chosen:
            row.escolhido === null
              ? null
              : {
                  id: String(row.escolhido),
                  title: row.titulo === null ? null : String(row.titulo),
                  ...secondOf(row),
                },
          reaction: row.reacao === null ? null : Number(row.reacao),
        }))
        const reacted = sessions
          .flatMap((s) => (s.reaction === null ? [] : [s.reaction]))
          .slice(0, weights.satisfaction.window)
        return {
          sessions,
          listed: sessions.map((s) => s.id),
          satisfaction:
            reacted.length === 0
              ? null
              : {
                  value: reacted.reduce((a, b) => a + b, 0) / reacted.length,
                  sessions: reacted.length,
                },
        }
      }),
    )
    if (found === null) return NO_SESSIONS
    // Only the Sessions the Conta sees are listed (#516); her Satisfação
    // is her own, from every one.
    const seen =
      (yield* AccountAccess) === null
        ? found.listed
        : yield* Effect.filter(found.listed, (id) =>
            readAnySession(id).pipe(
              Effect.flatMap(({ frontmatter }) => canSeeSession(frontmatter)),
              Effect.orElseSucceed(() => false),
            ),
          )
    const visible = found.sessions.filter((s) => seen.includes(s.id))
    return {
      total: visible.length,
      recent: visible.slice(0, limit),
      satisfaction: found.satisfaction,
    }
  })

export interface PersonDeleteInput extends WrittenBy {
  /** Slug, name or alias. */
  readonly person: string
}

export interface PersonDeleteResult {
  readonly person: string
  /** The Casas that went with her: only she was in them. */
  readonly households: readonly string[]
}

/** The folders not filed by a Pessoa's slug: the Sessions go or stay by
 * their Presentes, Moderação and the comentários by their target
 * (`social/moderation.ts`), and the Casas by their members. */
const SHARED_FOLDERS = new Set([
  SESSIONS_FOLDER,
  'moderation',
  'comments',
  'catalog',
  'households',
  'household-collections',
  'household-offers',
])

/** A document of hers: `<folder>/<slug>.md`, `<folder>/<slug>.json` or one
 * under `<folder>/<slug>/`. */
const ownedBy = (path: string, slugs: ReadonlySet<string>): boolean => {
  const [folder = '', name = ''] = path.split('/')
  return !SHARED_FOLDERS.has(folder) && slugs.has(name.split('.')[0] ?? '')
}

/** Takes the Pessoas out, inside one transaction: every document of theirs,
 * their names in the others', and their rows in both databases. The one place
 * that does, for every way a Pessoa goes. The paths it removed. */
const takeOut = (db: Connection | null, slugs: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const removed = (yield* store.list('')).filter((p) => ownedBy(p, slugs))
    for (const path of removed) yield* store.remove(path)
    removed.push(...(yield* forgetSocial(db, slugs, removed)))
    if (db !== null) yield* dropPeopleRows(db, [...slugs])
    yield* eraseWithin((users) => erasePeople(users, [...slugs]))
    // Her Notas previstas, kept in the cache database outside the store.
    yield* (yield* PredictionStore).forget([...slugs])
    return removed
  })

/** The Casas among the removed documents. */
const householdsOf = (paths: readonly string[]) =>
  paths.flatMap((path) => /^households\/(.+)\.md$/u.exec(path)?.[1] ?? [])

/** Whether a Session file names the Pessoa, as its Dono or a Presente of any
 * version. The files, not the database: a Session written since the last
 * rebuild counts. Retained Session files also keep Fatos about their Pessoas,
 * including Declarados that require the Pessoa to exist on rebuild. */
const inSomeSession = (slug: string) =>
  Effect.gen(function* () {
    for (const id of yield* sessionIds)
      if (sessionPeople((yield* readSessionFile(id)).frontmatter).has(slug))
        return true
    return false
  })

/** Takes a Pessoa out of filmes-dados and the database: one made by
 * mistake, whom no Session and no import names. A Dono, a Pessoa in a
 * Session or one with an import stays, with the reason. */
export const personDelete = (
  input: PersonDeleteInput,
): Effect.Effect<
  PersonDeleteResult,
  PersonWriteError,
  PersonServices | PredictionStore
> =>
  writePerson(input, `pessoa remover ${input.person}`, (db) =>
    Effect.gen(function* () {
      yield* ownSignIn
      const person = yield* resolvePerson(input.person)
      if (person.owner)
        return yield* engineError(
          'invalid_usage',
          `${person.slug} é Dono: tire o acesso antes`,
          'is_owner',
        )
      if (person.imports.length > 0)
        return yield* engineError(
          'invalid_usage',
          `${person.slug} tem histórico importado`,
          'has_imports',
        )
      if (yield* inSomeSession(person.slug))
        return yield* engineError(
          'invalid_usage',
          `${person.slug} está numa Sessão`,
          'in_session',
        )
      const store = yield* DataStore
      yield* store.ready
      const removed = yield* takeOut(db, new Set([person.slug])).pipe(
        Effect.catchTag('SqliteError', (error) =>
          Effect.fail(
            engineError(
              'outdated_database',
              `a Pessoa fica, porque o banco não aceitou a remoção (${error.message}): rode \`reconstruir\``,
            ),
          ),
        ),
      )
      return { person: person.slug, households: householdsOf(removed) }
    }),
  )

// Who may log in (#464): the Pessoa with an e-mail, and whether she is Dono, read through the `DataStore` like
// every other Pessoa, so the app never reads filmes-dados itself. The files are read on every call: a Pessoa who
// stops being Dono, or whose e-mail changes, is out on her next request (ADR 0007), and one just created is in at
// once.
//
// A file the engine cannot read (no name, an unknown key, a broken frontmatter) lets no one in, and the others
// still count. An e-mail two Pessoas share lets neither in.

/** A Pessoa found by her e-mail. Server only: the e-mail never goes to the
 * browser. */
export interface PersonLogin {
  readonly theme?: ThemePreference
  /** Her slug, the file name without `.md`. */
  readonly person: string
  readonly name: string
  /** In lower case, as the login compares it. */
  readonly email: string
  readonly admin: boolean
  /** Her Avatar from the gallery, if she chose one. */
  readonly avatar?: string
  /** Her profile has a PIN (`accountLogin` alone says it). */
  readonly pinned?: true
  /** The strip about the Relatórios de falha she still has (#2925). */
  readonly failureNotice?: Exclude<FailureNotice, null>
}

/** An e-mail as the login compares it. */
export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase()

/** The Pessoa in the file, or null when the engine refuses it. */
const readable = (path: string) =>
  readPerson(path).pipe(Effect.orElseSucceed(() => null))

/** The e-mail of a Pessoa, when it is an address. */
const emailOf = (person: Person): string | null =>
  person.email !== null && person.email.includes('@')
    ? normalizeEmail(person.email)
    : null

/** Every readable Pessoa with an e-mail; none without filmes-dados. */
const withEmail: Effect.Effect<
  ReadonlyArray<{ person: Person; email: string }>,
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const store = yield* DataStore
  const present = yield* store.ready.pipe(
    Effect.as(true),
    Effect.catchIf(
      (error) => error.code === 'missing_data',
      () => Effect.succeed(false),
    ),
  )
  if (!present) return []
  const prefix = `${PEOPLE_FOLDER}/`
  const files = (yield* store.list(PEOPLE_FOLDER)).filter(
    (path) => path.endsWith('.md') && !path.slice(prefix.length).includes('/'),
  )
  const people = yield* Effect.forEach(files, readable)
  return people.flatMap((person) => {
    const email = person === null ? null : emailOf(person)
    return person === null || email === null ? [] : [{ person, email }]
  })
})

const loginOf = ({
  person,
  email,
}: {
  person: Person
  email: string
}): PersonLogin => ({
  person: person.slug,
  name: person.name,
  email,
  admin: person.admin,
  ...(person.avatar && { avatar: person.avatar }),
  ...(person.audioProfile?.theme && { theme: person.audioProfile.theme }),
})

/** The one Pessoa among `people` with this e-mail, or null. */
const only = (
  people: ReadonlyArray<{ person: Person; email: string }>,
  email: string,
): PersonLogin | null => {
  const wanted = normalizeEmail(email)
  const found = people.filter((p) => p.email === wanted)
  return found.length === 1 && found[0] ? loginOf(found[0]) : null
}

/** The Pessoa whose e-mail is this one, Dono or not (the Trakt login,
 * #295), or null. */
export const personByEmail = (
  email: string,
): Effect.Effect<PersonLogin | null, EngineError, DataStore> =>
  Effect.map(withEmail, (people) => only(people, email))

/** The Dono whose e-mail is this one, or null: no Pessoa has it, the one
 * who has it is not Dono, or two Donos have it. */
export const ownerByEmail = (
  email: string,
): Effect.Effect<PersonLogin | null, EngineError, DataStore> =>
  Effect.map(withEmail, (people) =>
    only(
      people.filter((p) => p.person.owner),
      email,
    ),
  )

/** The Pessoa of this slug, only while her e-mail is hers alone (the
 * Trakt connection of a Pessoa, #269). */
export const personByLoginSlug = (
  slug: string,
): Effect.Effect<PersonLogin | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    if (!/^[\w-]+$/.test(slug)) return null
    const people = yield* withEmail
    const mine = people.find((p) => p.person.slug === slug)
    if (mine === undefined) return null
    const found = only(people, mine.email)
    return found?.person === slug ? found : null
  })

// The Link de reivindicação (#521, map #458, ADR 0010): a keeper hands a Pessoa with no Conta over to whoever opens
// the link and signs in with Google. The link is one use, good for `VALID_DAYS` from the day it is made, and
// revocable; making a new one revokes the one before. Only the token's hash is kept, in users.sqlite
// (`claim_links`). The app signs the token on top (`frontend/src/platform/claim-link.ts`).
//
// The account that opens it becomes `self` of the Pessoa, who becomes Dono with the account's e-mail; her keepers
// stay keepers. A new Google account is made on her. An account that already has a `self` Pessoa moves to her,
// unless its own has Notas; the old one is dropped when nothing names it, and kept by the account otherwise.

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
       * another Pessoa has the Google e-mail; `changed`: the account became
       * another Pessoa meanwhile, and the link still works. Nothing changed. */
      readonly reason:
        | ClaimLinkClosed
        | 'has_ratings'
        | 'email_taken'
        | 'changed'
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
    yield* ownSignIn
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
    yield* ownSignIn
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
    yield* ownSignIn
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
): ClaimByLink => ({
  kind: 'refused',
  reason,
})

/** The folders whose document of hers says nothing she would miss: her
 * browsers' push subscriptions, which Estreou she had (#3834), the receipts
 * of episodes already kept, what of them her Trakt is owed, and the retired
 * Stremio add-on (#1818). */
const NO_CONTENT = new Set([
  'people',
  'push',
  'release-notices',
  'episode-notices',
  'episode-receipts',
  'trakt-due',
  'stremio',
])

/** Whether she has a document besides her file, is in a Casa, commented in
 * public, or has a Denúncia about her or an Oculto standing. A folder this
 * does not know counts. */
const hasMade = (slug: string) =>
  Effect.gen(function* () {
    const her = new Set([slug])
    if (
      (yield* (yield* DataStore).list('')).some(
        (path) =>
          ownedBy(path, her) && !NO_CONTENT.has(path.split('/')[0] ?? ''),
      )
    )
      return true
    if (
      (yield* householdsAround(her)).some((casa) => casa.members.includes(slug))
    )
      return true
    if ((yield* readPublicComments).some((said) => said.author === slug))
      return true
    return yield* underModeration(slug)
  })

/** Whether a Conta besides `account` keeps the Pessoa. */
const keptByOther = (slug: string, account: string) =>
  accountsWithin(
    (db) =>
      db
        .prepare(
          'SELECT 1 FROM person_access WHERE person = ? AND account <> ?',
        )
        .get(slug, account) !== undefined,
  )

/** Nothing of hers would go with the Pessoa, and no one else would miss her:
 * nothing in her file besides who she is, and nothing made. */
const isEmpty = (person: Person, account: string) =>
  Effect.gen(function* () {
    if (yield* hasContent(person.slug)) return false
    if (yield* keptByOther(person.slug, account)) return false
    return !(yield* hasRatings(person)) && !(yield* hasMade(person.slug))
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
): Account | ClaimLinkClosed | 'email_taken' | 'changed' => {
  const row = liveLink(db, hash, today)
  if (typeof row === 'string') return row
  const { known, person } = next
  // Read before the lock: another claim of hers may have moved it since.
  if (accountBySub(db, next.sub)?.person !== known?.person) return 'changed'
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

/** The account's old Pessoa, no longer hers: out when nothing names her,
 * otherwise kept by the account, no longer Dono, and the Casas she was the
 * only Dono of close. */
const leave = (db: Connection | null, slug: string, account: string) =>
  Effect.gen(function* () {
    if ((yield* (yield* DataStore).read(personFile(slug))) === null) return
    const old = yield* readPersonBySlug(slug)
    // The Conta's, whether the Pessoa stays or goes: it is not hers to keep.
    yield* dropInvite(slug)
    if ((yield* isEmpty(old, account)) && !(yield* inSomeSession(slug))) {
      yield* takeOut(db, new Set([slug]))
      return
    }
    yield* savePersonAndSync(db, {
      ...old,
      owner: false,
      email: null,
      admin: false,
    })
    yield* closeUnownedHouseholds(slug)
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
    // The link used, the two Pessoas and what goes with the old one, all or
    // nothing: a failure leaves the link good for another try.
    const taken = yield* writePerson(
      { author: { name: target.name, email: known?.email ?? email } },
      `pessoa reivindicar ${target.slug}`,
      (db) =>
        Effect.gen(function* () {
          const taken = yield* accountsWithin((users) =>
            takeOver(users, hash, today, {
              known,
              email,
              sub: identity.sub,
              person: target.slug,
            }),
          )
          if (typeof taken === 'string') return taken
          yield* savePersonAndSync(db, {
            ...(yield* readPersonBySlug(target.slug)),
            owner: true,
            email: taken.email,
            admin: false,
          })
          if (known !== null) yield* leave(db, known.person, known.id)
          return taken
        }),
    )
    if (typeof taken === 'string') return refused(taken)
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

// Claiming a Pessoa by e-mail (#518, map #458, ADR 0010): a new Google login whose verified e-mail is the `email:`
// of a Pessoa no Conta is yet (a guest, someone a Dono described) gets her, not a new empty Pessoa. The Conta takes
// her as `self` in users.sqlite first, inside its lock, so two logins never claim her both; then her file becomes
// Dono (`owner: true`) in one store transaction. A file write that fails gives the Conta back; a crash between the
// two is finished by her next login.
//
// Whoever kept her stays `keeper`, so the Sessions they shared keep working; she sees them on her page and takes
// one away.

/** Her file made Dono, signed by herself. */
const claimMakeOwner = (person: Person, email: string) =>
  writePerson(
    { author: { name: person.name, email } },
    `pessoa reivindicar ${person.slug}`,
    (db) => savePersonAndSync(db, { ...person, owner: true, email }),
  )

/** The Conta `account` (built by the caller) claims the Pessoa `slug`:
 * null when a Conta already is her or has the e-mail. */
const claimByEmail = (account: Account) =>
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
    yield* claimMakeOwner(person, claimed.email).pipe(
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
const finishClaim = (account: Account, person: Person) =>
  Effect.gen(function* () {
    const email = person.email === null ? null : normalizeEmail(person.email)
    if (person.owner || email !== account.email) return person
    yield* claimMakeOwner(person, account.email)
    return yield* readPersonBySlug(person.slug)
  })

/** The Pessoa `name`, when the request's Conta is her: only she sees or
 * removes her keepers. A run with no Conta (a script) sees everything. */
const herself = (name: string) =>
  Effect.gen(function* () {
    yield* ownSignIn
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

// The derived database's rows of Pessoas that are gone (#606): every table with a `pessoa` column holds a Pessoa of
// filmes-dados (taste, imports, Sessions' Presentes and reactions), and `pessoas` holds her by slug. The social tables of
// map #459 name her by their own columns: her watches that were Diário entries (`watch_notes`, by `entry`), the Seguir
// either way (`follows`) and her Listas (`film_lists.owner`, with their `film_list_items`), her Curtidas (`hearts.person`)
// and her Comentários públicos (`public_comments.author`), with the others' on her entries, Listas and watched marks
// (`seen:`), and her Favoritos (`favorites.person`). The account deletion drops those of the Pessoas it takes out; the
// start-up reload (`data/reload.ts`) drops those of any Pessoa the store no longer has, so a database built from an older
// filmes-dados cannot bring her back.

const personTables = (db: Connection) =>
  Effect.map(
    db.all(
      `SELECT m.name AS name FROM sqlite_master m, pragma_table_info(m.name) c
       WHERE m.type = 'table' AND c.name = 'pessoa' ORDER BY m.name`,
    ),
    (rows) => rows.map((row) => String(row['name'])),
  )

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ')

/** Drops every row of the Pessoas. */
const dropPeopleRows = (db: Connection, slugs: readonly string[]) =>
  Effect.gen(function* () {
    if (slugs.length === 0) return
    for (const table of yield* personTables(db))
      yield* db.run(
        `DELETE FROM "${table}" WHERE pessoa IN (${marks(slugs.length)})`,
        ...slugs,
      )
    const them = marks(slugs.length)
    yield* db.run(
      `DELETE FROM follows WHERE follower IN (${them}) OR followed IN (${them})`,
      ...slugs,
      ...slugs,
    )
    yield* db.run(
      `DELETE FROM hearts WHERE person IN (${them}) OR target IN
       (SELECT 'diary:' || entry FROM watch_notes WHERE person IN (${them})
        UNION SELECT 'list:' || id FROM film_lists WHERE owner IN (${them}))
       OR substr(target, 1, instr(target, '.')) IN (${them})`,
      ...slugs,
      ...slugs,
      ...slugs,
      ...slugs.map((slug) => `seen:${slug}.`),
    )
    yield* db.run(
      `DELETE FROM public_comments WHERE author IN (${them}) OR target IN
       (SELECT 'diary:' || entry FROM watch_notes WHERE person IN (${them})
        UNION SELECT 'list:' || id FROM film_lists WHERE owner IN (${them}))
       OR substr(target, 1, instr(target, '.')) IN (${them})`,
      ...slugs,
      ...slugs,
      ...slugs,
      ...slugs.map((slug) => `seen:${slug}.`),
    )
    yield* db.run(
      `DELETE FROM film_list_items WHERE list IN
       (SELECT id FROM film_lists WHERE owner IN (${them}))`,
      ...slugs,
    )
    yield* db.run(`DELETE FROM film_lists WHERE owner IN (${them})`, ...slugs)
    yield* db.run(`DELETE FROM watch_notes WHERE person IN (${them})`, ...slugs)
    yield* db.run(
      `DELETE FROM hidden_sessions WHERE person IN (${them})`,
      ...slugs,
    )
    yield* db.run(`DELETE FROM favorites WHERE person IN (${them})`, ...slugs)
    yield* db.run(`DELETE FROM pessoas WHERE slug IN (${them})`, ...slugs)
  })

/** Drops every row of a Pessoa the database has (in `pessoas`) and
 * `slugs` lacks. */
export const keepPeopleRows = (db: Connection, slugs: readonly string[]) =>
  Effect.gen(function* () {
    const keep = new Set(slugs)
    const absent = (yield* db.all('SELECT slug FROM pessoas'))
      .map((row) => String(row['slug']))
      .filter((slug) => !keep.has(slug))
    yield* dropPeopleRows(db, absent)
  })

// Open sign-up (#497, map #458, ADR 0010): a verified Google login is an account, known by Google's `sub`, and Dono
// of her own Pessoa (`self`).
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
      /** She has not given the sign-up step yet (#2534): until she does,
       * `accountLogin` is no one. */
      readonly consentPending: boolean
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
const accountsLoginOf = (person: Person, email: string): PersonLogin | null =>
  person.owner ? loginOf({ person, email }) : null

/** The e-mail's local part as a name (#1109): its dots and underscores
 * are spaces, and each word starts in capital ("nova.pessoa" is "Nova
 * Pessoa"). */
const nameOfEmail = (email: string) =>
  (email.split('@')[0] ?? '')
    .split(/[._\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1))
    .join(' ')

/** The name for her Pessoa: Google's, or her e-mail's local part. The name
 * of the Pessoas excluídas is nobody's, whatever number follows it. */
const baseName = (identity: GoogleIdentity) => {
  const name = pyStrip(identity.name ?? '') || nameOfEmail(identity.email)
  return name === '' || isDeletedSlug(personSlug(name)) ? 'Pessoa' : name
}

/** The `n`th name and slug to try: `Ana`, `ana`; `Ana 2`, `ana-2`. */
const candidate = (base: string, n: number) => {
  const name = n === 1 ? base : `${base} ${n}`
  return { name, slug: personSlug(name) || `pessoa-${n}` }
}

/** The first name and slug no Pessoa has and `reserved` does not hold. */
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
      held: true,
      owner: true,
      email,
      author: { name, email },
    })
  })

/** Her Pessoa, created again when the file went missing. Another login of
 * the same Google account (a second tab, another device) may write it
 * between the read and the create: that file is hers, and it stands. */
const ownPerson = (account: Account, identity: GoogleIdentity) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const missing = () =>
      Effect.map(
        store.read(personFile(account.person)),
        (file) => file === null,
      )
    if (yield* missing())
      yield* createOwn(account.person, identity, account.email).pipe(
        Effect.catchIf(
          (e) => e._tag === 'EngineError' && e.code === 'person_exists',
          (e) =>
            Effect.flatMap(missing(), (still) =>
              still ? Effect.fail(e) : Effect.void,
            ),
        ),
      )
    return yield* readPersonBySlug(account.person)
  })

const signedIn = (account: Account, person: Person, created: boolean) =>
  Effect.map(
    readAccounts((db) => (consentMissing(db, account.id)?.length ?? 0) > 0),
    (consentPending): SignIn => {
      const login = accountsLoginOf(person, account.email)
      return login === null
        ? CLAIM
        : {
            kind: 'account',
            account: account.id,
            login,
            created,
            consentPending,
          }
    },
  )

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
    return yield* signedIn(account, yield* readPersonBySlug(slug), false)
  })

/** A new account and her new Pessoa. */
const signUp = (identity: GoogleIdentity, email: string) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const people = yield* readPeople
    const taken = yield* takenSlugs
    const account = yield* writeAccounts((db) => {
      if (accountByEmail(db, email) !== null) return null
      const { slug } = freeName(
        baseName(identity),
        people,
        (s) => taken(s) || personTaken(db, s),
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
    return yield* signedIn(account, person, true)
  })

/** The login of the account Google's `sub` already has. */
const knownSignIn = (known: Account, identity: GoogleIdentity, email: string) =>
  Effect.gen(function* () {
    if (known.email !== email)
      yield* writeAccounts((db) => updateEmail(db, known.id, email))
    const account = yield* readAccounts((db) => accountById(db, known.id))
    if (account === null) return CLAIM
    const person = yield* ownPerson(account, identity)
    return yield* signedIn(account, yield* finishClaim(account, person), false)
  })

/** The first login of a `sub`: the account it makes, links or claims. */
const firstSignIn = (
  identity: GoogleIdentity,
  email: string,
  newAccounts: boolean,
) =>
  Effect.gen(function* () {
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
    return yield* signedIn(
      claimed,
      yield* readPersonBySlug(claimed.person),
      false,
    )
  })

/** The account of this Google login, made at the first one. Two first
 * logins of one `sub` at once (two tabs, or the e2e's two projects) both
 * miss the account; the one that loses users.sqlite's lock finds the
 * e-mail taken, and is the other's login, not a claim. */
export const signIn = (
  identity: GoogleIdentity,
  { newAccounts = true }: SignInOptions = {},
) =>
  Effect.gen(function* () {
    const email = normalizeEmail(identity.email)
    const bySub = readAccounts((db) => accountBySub(db, identity.sub))
    const known = yield* bySub
    if (known !== null) return yield* knownSignIn(known, identity, email)
    const first = yield* firstSignIn(identity, email, newAccounts)
    if (first.kind !== 'claim') return first
    const raced = yield* bySub
    return raced === null ? first : yield* knownSignIn(raced, identity, email)
  })

const ownerCache = connectionCache<{
  login: PersonLogin
  file: string | null
}>()

/** That `whose` profile has a PIN. Apart from the login's cache, which a new PIN
 * does not renew. */
const pinOf = (
  db: Parameters<typeof noticeOf>[0],
  whose: { readonly person: string | null } | null,
) => whose && pinSalt(db, whose.person) !== null && { pinned: true as const }

/** The `self` Pessoa of a logged-in account, while she is Dono; null for an
 * account that is not there, whose Pessoa is gone or not Dono, or that has
 * not given the sign-up step (#2534, `accountConsent`). `beforeConsent`
 * finds her even then, for the data-subject rights (LGPD art. 18): she
 * downloads or deletes her data without accepting the Termos. */
export const accountLogin = (
  id: string,
  options: { readonly beforeConsent?: boolean } = {},
) =>
  Effect.gen(function* () {
    const { cache, version, hit, account, notice, pin, pending } =
      yield* readAccounts((db) => {
        const state = ownerCache(db)
        const cached = state.cache.get(id, state.version)
        // Only a login that gave the sign-up step is cached (#2534).
        const missing = !cached && (consentMissing(db, id)?.length ?? 0) > 0
        const refused = missing && !options.beforeConsent
        const found = cached || refused ? null : accountById(db, id)
        return {
          ...state,
          hit: cached,
          pending: missing,
          account: found,
          notice: noticeOf(db, found),
          pin: pinOf(db, cached?.login ?? found),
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
    if (hit && hit.file === file) return { ...hit.login, ...pin }
    const person = yield* readPersonBySlug(slug).pipe(
      Effect.orElseSucceed(() => null),
    )
    const signed = person === null ? null : accountsLoginOf(person, email)
    const login = signed && {
      ...signed,
      ...(notice && { failureNotice: notice }),
    }
    if (login && !pending) cache.set(id, version, { login: { ...login }, file })
    return login && { ...login, ...pin }
  })

/** Reconfirm an existing Google identity without creating or updating an account. */
export const accountIdBySubject = (subject: string) =>
  readAccounts((db) => accountBySub(db, subject)?.id ?? null)

/** The account Google's e-mail names, for a login cookie from before
 * accounts, which kept only the e-mail. */
export const accountIdByEmail = (email: string) =>
  readAccounts((db) => accountByEmail(db, normalizeEmail(email))?.id ?? null)

/** The Pessoas an account may see and edit, `self` first. */
export const accountAccess = (id: string) =>
  readAccounts((db): ReadonlyArray<PersonAccess> => accessOf(db, id))

// "Excluir minha conta" (#606, LGPD art. 18, research #590): the request's Conta deletes herself, at once and
// without undo.
//
// What goes: her own Pessoa; the Pessoas only she keeps (no other Conta has Acesso to them, and none is a Dono);
// every document under their slug (`people/<slug>.md`, `imports/<slug>/...`, her Diário, Listas, Seguir and
// Bloqueios, and any later kind keyed the same way); the Sessions whose Dono and Presentes all go. The Seguir and
// Bloqueios of others on her, the Denúncias she made or about her, and the Oculto on her Perfil go too
// (`social/forget.ts`). In a Session another Conta sees, each of them becomes "Pessoa excluída"
// (`sessions/anonymise.ts`). Another Pessoa's file that names her by name says "Pessoa excluída" instead. The
// derived database loses their rows in the same transaction, and the cache database their stored Notas previstas
// (#1703); users.sqlite loses the Conta, the Acessos, her name and e-mail in `changes`, and records the erasure
// (`data/erasure.ts`).
//
// A Conta of a Dono of before sign-up keeps the Pessoas of before while another Dono exists: those are shared with
// Donos who have not logged in yet (#815).
//
// Only on the sqlite store: under the git store every write is a commit kept in history (research #590), so it
// refuses until the cutover. The login cookies, MCP grants and the Trakt connection are the app's (`auth.sqlite`),
// which drops them when this succeeds.

/** How long a `VACUUM INTO` copy may still hold her (research #590: the
 * last one that has her goes at most 28 nights after; the screen promises
 * 30 days). */
const BACKUP_DAYS = 30

/** What goes, read for the request's Conta. */
const plan = Effect.gen(function* () {
  yield* ownSignIn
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
    backupsUntil: addDays(today, BACKUP_DAYS),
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
  /** The Casas that went with them. */
  readonly households: readonly string[]
  readonly backupsUntil: string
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

/** A step once the Conta is gone: its failure is for the log, and never says
 * the deletion failed. */
const afterCommit = <A, E, R>(step: Effect.Effect<A, E, R>) =>
  step.pipe(
    Effect.catchCause((cause) =>
      Effect.logError('account deletion: a step after it failed', cause),
    ),
  )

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
    const at = new Date(yield* Clock.currentTimeMillis).toISOString()
    const sessions = yield* store.transaction(
      { author: ENGINE_AUTHOR, message: DELETION_MESSAGE },
      (db) =>
        Effect.gen(function* () {
          const sessions = yield* sessionsOf(db, gone, removed)
          removed.push(...(yield* takeOut(db, slugs)))
          for (const person of yield* readPeople) {
            const body = scrubWords(person.body, names)
            if (body !== person.body)
              yield* savePersonAndSync(db, { ...person, body })
          }
          yield* accountsWithin((users) =>
            eraseAccountRows(users, {
              account: account.id,
              email: account.email,
              words: [...slugs, ...names],
              people: [...slugs],
              paths: removed,
              at,
            }),
          )
          return sessions
        }),
    )
    yield* afterCommit(forgetReports(account.id))
    yield* afterCommit(emptyWal)
    return {
      people: [...slugs],
      erasedSessions: sessions.erased,
      anonymisedSessions: sessions.anonymised,
      households: householdsOf(removed),
      backupsUntil,
    } satisfies DeletedAccount
  })
