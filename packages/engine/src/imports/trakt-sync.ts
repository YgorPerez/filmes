// A Pessoa's Trakt read by the API (#269): her own account through the
// connection the app keeps (OAuth with PKCE, #279), or any public profile by
// its username with the client id alone. The lists come in the shape of the
// Raw Export's JSONs, so they are kept in filmes-dados as one snapshot
// (`imports/<slug>/trakt-api-<sha>.json`) and load as the ZIPs do
// (`trakt.ts`): the Fatos keep their `trakt:` ids, and the same play
// imported from a ZIP and from the API is one Fato. Each snapshot holds the
// whole profile, so a new one replaces the one before.
//
// The Séries de TV come too (#515): the show Notas and watchlist load as
// the ZIP's, and the episodes go into her episode history (#513), so an
// episode seen in a ZIP and by the API is one Fato. A list of the shows
// that fails is a warning: the films still load, and the snapshot keeps
// that list from the one before.
//
// It runs from the import page ("Sincronizar agora", or a username) and when
// a new Session opens, for each Presente with a connection or a username
// (`syncAttendeesTrakt`).
import { Effect, Option, Result } from 'effect'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { isMapping, pyStrValue } from '../data/yaml.ts'
import { resolvePerson, savePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import {
  TRAKT_ATTRIBUTION,
  type Attribution,
} from '../recommendation/attributions.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import type { Run } from '../runtime/Run.ts'
import type { Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import {
  readTraktLists,
  TRAKT_REVOKED,
  TRAKT_SHOW_LISTS,
  TraktAccess,
  traktRevokedWarning,
  type TraktConnection,
} from '../sources/Trakt.ts'
import type { Transport } from '../sources/Source.ts'
import { attempt } from './attempt.ts'
import { storedImports, storeImport } from './stored.ts'
import { readTraktSnapshotTv, snapshotLists } from './trakt-export.ts'
import {
  loadPersonTrakt,
  mergeTraktEpisodes,
  personTraktRows,
  requireImportTables,
  TRAKT_API_KIND,
  TRAKT_KIND,
  traktFactCounts,
  traktShowCounts,
  type TraktEpisodesImported,
  type TraktFactCounts,
  type TraktReport,
  type TraktShowCounts,
} from './trakt.ts'
import { tasteChange, tasteSnapshot, type TasteChange } from './taste-change.ts'

/** A Trakt username as its profile's address has it. */
const TRAKT_USER = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

/** The original name a snapshot of the connected account records. */
const CONNECTED = 'conta conectada'

/** The public username her latest snapshot read, or null (none, or her
 * connected account). */
export const linkedTraktUser = (person: Person): string | null => {
  const latest = person.imports
    .filter(isMapping)
    .filter((record) => record.get('kind') === TRAKT_API_KIND)
    .at(-1)
  const original =
    latest === undefined ? '' : pyStrValue(latest.get('original') ?? null)
  return original.startsWith('@') ? original.slice(1) : null
}

export interface TraktSyncInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** A public username to read; without it, her connected account, or the
   * username she was linked to before. */
  readonly user?: string | undefined
  /** Who asked: the commit's author. */
  readonly author: Author
}

export interface TraktSync extends TraktReport {
  readonly person: string
  /** `me` (her connected account) or the username read. */
  readonly user: string
  /** The kept snapshot, relative to filmes-dados. */
  readonly file: string
  /** False when the profile had not changed since the last read. */
  readonly newFile: boolean
  readonly facts: TraktFactCounts
  readonly newFacts: TraktFactCounts
  /** The same for the Séries de TV (#515). */
  readonly showFacts: TraktShowCounts
  readonly newShowFacts: TraktShowCounts
  readonly episodes: TraktEpisodesImported
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  readonly attributions: readonly Attribution[]
  /** Trakt refused her grant: read by her username, she must reconnect. */
  readonly revoked?: true
  /** A list of her shows did not answer: they stay as they were. */
  readonly showsMissing?: true
  /** Her reconnection, or the shows that did not come. */
  readonly warnings?: readonly string[]
}

type Token = string | null | typeof TRAKT_REVOKED

/** Her connection's token: null when she has none or it failed, or
 * `TRAKT_REVOKED` when Trakt refused to refresh it. The app drops a refused
 * grant, so the next ask finds her not connected: ask once per read. */
const tokenOf = (connection: TraktConnection, person: string) =>
  Effect.tryPromise({
    try: (signal): Promise<Token> => connection.accessToken(person, signal),
    catch: () => null,
  }).pipe(Effect.orElseSucceed((): Token => null))

/** The Pessoa without her snapshots older than `kept`, their files gone. */
const dropOlderSnapshots = (person: Person, kept: string) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const old = person.imports
      .filter(isMapping)
      .filter(
        (record) =>
          record.get('kind') === TRAKT_API_KIND &&
          pyStrValue(record.get('file') ?? null) !== kept,
      )
    if (old.length === 0) return person
    const updated: Person = {
      ...person,
      imports: person.imports.filter(
        (record) => !old.includes(record as never),
      ),
    }
    yield* savePerson(updated)
    for (const record of old)
      yield* store.remove(pyStrValue(record.get('file') ?? null))
    return updated
  })

/** What she is told when a list of her shows did not answer (#515). */
const showsFailedWarning = (name: string, reason: string) =>
  `As séries do Trakt de ${name} não vieram (o Trakt não respondeu: ${reason}); ficou o que já estava.`

/** The lists of her latest snapshot, or none. */
const latestSnapshot = (person: Person) =>
  Effect.map(
    storedImports(person, TRAKT_API_KIND, (path, content) =>
      attempt(() => snapshotLists(path, content)),
    ),
    (all) => all.at(-1) ?? {},
  )

/** Reads her Trakt by `user`, or with `token`, or by the username she was
 * linked to, and keeps it. */
const readTrakt = (
  connection: TraktConnection,
  person: Person,
  input: {
    readonly user: string | undefined
    readonly token: string | null
    readonly author: Author
    /** Why she cannot be read, when nothing links her. */
    readonly unlinked?: string
  },
) =>
  Effect.gen(function* () {
    const { token } = input
    const user = input.user ?? (token !== null ? 'me' : linkedTraktUser(person))
    if (user === null)
      return yield* engineError(
        'invalid_usage',
        input.unlinked ??
          `${person.name} não conectou o Trakt nem tem um usuário do Trakt`,
        'trakt_not_linked',
      )
    if (user !== 'me' && !TRAKT_USER.test(user))
      return yield* engineError(
        'invalid_usage',
        `${JSON.stringify(user)} não é um usuário do Trakt`,
        'trakt_user_missing',
      )
    const lists = yield* readTraktLists(user, connection.clientId, token).pipe(
      Effect.catchTag('SourceFailure', (failure) =>
        Effect.fail(
          engineError(
            'source_unavailable',
            `o Trakt não respondeu (${failure.reason})`,
          ),
        ),
      ),
    )
    if (lists === 'missing')
      return yield* engineError(
        'invalid_usage',
        `o Trakt não tem o usuário ${user}`,
        'trakt_user_missing',
      )
    if (lists === 'private')
      return yield* engineError(
        'source_unavailable',
        `o perfil ${user} do Trakt é privado`,
        'trakt_private',
      )
    const { shows, showsFailed, ...films } = lists
    // A list of the shows that did not answer: the one before, if any.
    const before = showsFailed === null ? {} : yield* latestSnapshot(person)
    const kept = Object.fromEntries(
      TRAKT_SHOW_LISTS.flatMap((key) => {
        const list = shows[key] ?? before[key]
        return Array.isArray(list) ? [[key, list]] : []
      }),
    )
    const content = Buffer.from(
      `${JSON.stringify({ user, ...films, ...kept })}\n`,
    )
    const writer = yield* DataStore
    return yield* writer.transaction(
      { author: input.author, message: `sync trakt ${person.slug}: ${user}` },
      (db) =>
        Effect.gen(function* () {
          yield* requireImportTables(db)
          const before = yield* traktFactCounts(db, person.slug)
          const showsBefore = yield* traktShowCounts(db, person.slug)
          const taste = yield* tasteSnapshot(db, person.slug)
          const kept = yield* storeImport(
            person,
            TRAKT_API_KIND,
            user === 'me' ? CONNECTED : `@${user}`,
            content,
            'json',
          )
          const current = yield* dropOlderSnapshots(kept.person, kept.file)
          const report = yield* loadPersonTrakt(
            db,
            current,
            yield* personTraktRows(current),
          )
          const episodes = yield* mergeTraktEpisodes(
            db,
            current,
            yield* attempt(
              () => readTraktSnapshotTv(kept.file, content).episodes,
            ),
          )
          const after = yield* traktFactCounts(db, person.slug)
          const showsAfter = yield* traktShowCounts(db, person.slug)
          const done: TraktSync = {
            ...report,
            person: person.slug,
            user,
            file: kept.file,
            newFile: kept.new,
            facts: after,
            changes: yield* tasteChange(db, person.slug, TRAKT_KIND, taste),
            newFacts: {
              ratings: after.ratings - before.ratings,
              seen: after.seen - before.seen,
              watchlist: after.watchlist - before.watchlist,
            },
            showFacts: showsAfter,
            newShowFacts: {
              ratings: showsAfter.ratings - showsBefore.ratings,
              watchlist: showsAfter.watchlist - showsBefore.watchlist,
            },
            episodes,
            attributions: [TRAKT_ATTRIBUTION],
            ...(showsFailed !== null && {
              showsMissing: true,
              warnings: [showsFailedWarning(person.name, showsFailed)],
            }),
          }
          return done
        }),
    )
  })

/** Reads the Pessoa's Trakt and keeps it (`sincronizar agora`). */
export const syncTrakt = (
  input: TraktSyncInput,
): Effect.Effect<
  TraktSync,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | DataStore | Transport
> =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (connection === null)
      return yield* engineError(
        'source_unavailable',
        'o Trakt não está configurado neste servidor (FILMES_TRAKT_CLIENT_ID)',
        'trakt_off',
      )
    const person = yield* resolvePerson(input.person)
    const typed = input.user?.trim().replace(/^@/, '') || undefined
    const token =
      typed === undefined ? yield* tokenOf(connection, person.slug) : null
    if (token !== TRAKT_REVOKED)
      return yield* readTrakt(connection, person, {
        user: typed,
        token,
        author: input.author,
      })
    // Refused: her username, if she has one, and a warning; without one,
    // the refusal says it.
    const warning = traktRevokedWarning(person.name)
    const read = yield* readTrakt(connection, person, {
      user: undefined,
      token: null,
      author: input.author,
      unlinked: warning,
    })
    return {
      ...read,
      revoked: true,
      warnings: [warning, ...(read.warnings ?? [])],
    }
  })

const SESSION_WARNING = (name: string) =>
  `Não deu para atualizar o Trakt de ${name}; a Sessão usa o que já estava.`

/** Before a new Session (#269): reads the Trakt of each Presente who
 * connected hers or has a username, so what she watched yesterday is a
 * Já visto today. A failure is a warning, never a failed Session; a server
 * without Trakt does nothing. */
export const syncAttendeesTrakt = (
  attendees: ReadonlyArray<string>,
  author: Author,
): Effect.Effect<
  string[],
  never,
  Environment | Sqlite | Run | DataStore | Transport
> =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (connection === null) return []
    const warnings: string[] = []
    for (const name of attendees) {
      const person = yield* Effect.option(resolvePerson(name))
      if (Option.isNone(person)) continue
      const token = yield* tokenOf(connection, person.value.slug)
      if (token === TRAKT_REVOKED)
        warnings.push(traktRevokedWarning(person.value.name))
      const bearer = token === TRAKT_REVOKED ? null : token
      if (bearer === null && linkedTraktUser(person.value) === null) continue
      const synced = yield* Effect.result(
        readTrakt(connection, person.value, {
          user: undefined,
          token: bearer,
          author,
        }).pipe(
          Effect.timeoutOrElse({
            duration: '20 seconds',
            orElse: () =>
              Effect.fail(engineError('source_unavailable', 'timeout')),
          }),
        ),
      )
      if (Result.isFailure(synced))
        warnings.push(SESSION_WARNING(person.value.name))
      else warnings.push(...(synced.success.warnings ?? []))
    }
    return warnings
  })
