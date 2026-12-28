import {
  type StoreState,
  RestartStore,
  fileIdentity,
} from '../runtime/RestartStore.ts'
import { createHash } from 'node:crypto'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { Effect, Clock, Context, Layer } from 'effect'
import type { DatabasePool } from '../sqlite/pool.ts'
import { observer } from '../sqlite/observer.ts'
import { migrate } from '../sqlite/migrate.ts'
import {
  type CacheScope,
  type Connection,
  Sqlite,
  SqliteError,
  touchesScope,
  type WriteScopedOptions,
} from '../sqlite/Sqlite.ts'
import {
  Environment,
  type EngineError,
  engineError,
} from '../runtime/EngineError.ts'
import { existsSync } from 'node:fs'
import type { Person } from '../people/Person.ts'
import {
  folderDocuments,
  git,
  GitError,
  runGit,
  makePusher,
  type PushStatus,
  type Repo,
  documentPath,
} from './git.ts'
import {
  type AddedEpisode,
  type AddedExtras,
  type AdditionToKeep,
  type CatalogAddition,
  CATALOG_ADDITIONS_PATH,
  formatAdditions,
  type KeptAddition,
  mergedAdditions,
  parseAdditions,
  sortedAdditions,
  withEpisodes,
  bareAddition,
} from './catalog-additions.ts'

// The documents and the audit trail (#465). `body` holds the exact text or bytes the git store would write at
// `path`; `changes` is one row per transaction, as `git log` was: when, who, what for, and which paths.

const documents = `
CREATE TABLE documents (
  path TEXT PRIMARY KEY,
  body BLOB NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE changes (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_email TEXT NOT NULL,
  message TEXT NOT NULL,
  paths TEXT NOT NULL
) STRICT;
`

// The accounts of open sign-up (#497, ADR 0010): one per Google `sub`, with the e-mail Google gave last and her own
// Pessoa, and who may see and edit which Pessoa (`self`: the account is her; `keeper`: it looks after her). Here
// whichever store is on, so sign-up does not wait for the cutover.

const accounts = `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  created_on TEXT NOT NULL,
  person TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE person_access (
  person TEXT NOT NULL,
  account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('self', 'keeper')),
  PRIMARY KEY (person, account)
) STRICT;
CREATE INDEX person_access_account ON person_access (account);
`

// Which accounts are of a Dono of before sign-up (#815): their first login kept the Pessoas of before sign-up, and
// a Pessoa only they (and no sign-up account) have Acesso to is still one of those, so the next such Dono keeps her
// too, and never a sign-up account's Pessoa. Before #516 only those accounts had a `keeper` row, which marks the
// ones that are there.

const keptMigration = `
ALTER TABLE accounts ADD COLUMN before_sign_up INTEGER NOT NULL DEFAULT 0
  CHECK (before_sign_up IN (0, 1));
UPDATE accounts SET before_sign_up = 1
  WHERE id IN (SELECT account FROM person_access WHERE role = 'keeper');
`

// The Links de reivindicação (#521, ADR 0010): a keeper hands a Pessoa with no Conta over to whoever opens the link
// and signs in. Only the token's hash is kept; a link is good once, until `expires_on` (excluded), and while not
// revoked. `account` is the keeper's Conta that made it (null for a script).

const claimLinks = `
CREATE TABLE claim_links (
  token_hash TEXT PRIMARY KEY,
  person TEXT NOT NULL,
  account TEXT,
  created_on TEXT NOT NULL,
  expires_on TEXT NOT NULL,
  used_on TEXT,
  revoked_on TEXT
) STRICT;
CREATE INDEX claim_links_person ON claim_links (person);
`

// The erasures of "Excluir minha conta" (#606, research #590): one row per document removed, with the hashes of the
// Conta and of the path, never either in the clear. A `VACUUM INTO` copy restored after a failure still has her;
// the restore applies every erasure newer than the copy before the app serves.

const erasures = `
CREATE TABLE erasures (
  at TEXT NOT NULL,
  account_hash TEXT NOT NULL,
  path_hash TEXT
) STRICT;
`

// Casa debrid credentials (#1812): ciphertext only, keyed by Casa slug, and
// deliberately outside documents so "Baixar meus dados" never includes it.
const householdDebrid = `
CREATE TABLE household_debrid (
  household TEXT PRIMARY KEY,
  service TEXT NOT NULL CHECK (service IN ('real-debrid', 'torbox', 'alldebrid', 'premiumize')),
  configured_on TEXT NOT NULL,
  nonce TEXT NOT NULL,
  tag TEXT NOT NULL,
  ciphertext TEXT NOT NULL
) STRICT;
`

// users.sqlite's migrations, in order (#465), as `auth-database.ts`: the version of each is its position, and its
// checksum is kept, so an applied one that changes is refused. Append a file here; never edit an applied one.
// TypeScript, not `.sql`: the app's bundle carries no `.sql` files.

const USERS_MIGRATIONS: readonly string[] = [
  documents,
  accounts,
  keptMigration,
  claimLinks,
  erasures,
  householdDebrid,
  `
  CREATE TABLE profile_pins (
    person TEXT PRIMARY KEY,
    salt TEXT NOT NULL,
    verifier TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER forget_profile_pin AFTER DELETE ON person_access
  WHEN NOT EXISTS (SELECT 1 FROM person_access WHERE person = OLD.person)
  BEGIN
    DELETE FROM profile_pins WHERE person = OLD.person;
  END;
  `,
  // A Casa's DeepL key (#1944), sealed like the debrid key: ciphertext
  // only, outside the documents, gone with the Casa.
  `
  CREATE TABLE household_deepl (
    household TEXT PRIMARY KEY,
    configured_on TEXT NOT NULL,
    nonce TEXT NOT NULL,
    tag TEXT NOT NULL,
    ciphertext TEXT NOT NULL
  ) STRICT;
  `,
  // The Casa's OpenSubtitles.com login (#1956), kept like household_debrid.
  `
  CREATE TABLE household_opensubtitles (
    household TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    configured_on TEXT NOT NULL,
    nonce TEXT NOT NULL,
    tag TEXT NOT NULL,
    ciphertext TEXT NOT NULL
  ) STRICT;
  `,
  // The Acesso compartilhado's identifier (#2135), sealed, shown back to a
  // Dono member; sign-in keeps the hash in the Casa's document. A login set
  // before this has no identifier: its date comes from the change log.
  `
  CREATE TABLE household_access (
    household TEXT PRIMARY KEY,
    configured_on TEXT NOT NULL,
    nonce TEXT,
    tag TEXT,
    ciphertext TEXT
  ) STRICT;
  INSERT INTO household_access (household, configured_on)
  SELECT substr(message, length('casa set login ') + 1), substr(max(at), 1, 10)
  FROM changes WHERE message LIKE 'casa set login %'
  GROUP BY message;
  `,
  `
  CREATE TABLE edit_receipts (
    person TEXT NOT NULL,
    account TEXT NOT NULL,
    operation TEXT NOT NULL,
    payload TEXT NOT NULL,
    destination TEXT NOT NULL,
    PRIMARY KEY(person, account, operation),
    FOREIGN KEY(person, account) REFERENCES person_access(person, account) ON DELETE CASCADE
  ) STRICT;
  `,
  // The Títulos acrescentados (#2459, ADR 0018): the Lançamentos that joined
  // the Catálogo when the list was read. A film never leaves it.
  `
  CREATE TABLE catalog_additions (
    tconst TEXT PRIMARY KEY,
    tmdb_id INTEGER NOT NULL,
    added_on TEXT NOT NULL
  ) STRICT;
  `,
  // The minimal row each Título acrescentado joined with (ADR 0018), so a
  // rebuild or a swapped-in database gives it back with no network.
  `
  ALTER TABLE catalog_additions ADD COLUMN title TEXT NOT NULL DEFAULT '';
  ALTER TABLE catalog_additions ADD COLUMN original_title TEXT NOT NULL DEFAULT '';
  ALTER TABLE catalog_additions ADD COLUMN year INTEGER;
  ALTER TABLE catalog_additions ADD COLUMN poster TEXT;
  `,
  // The sign-up step (#2534): the day the Conta declared she is 18 or
  // older, and the version of the Termos she accepted, with its day. A
  // Conta of before it has none, and confirms on her next visit.
  `
  ALTER TABLE accounts ADD COLUMN adult_on TEXT;
  ALTER TABLE accounts ADD COLUMN terms_version INTEGER;
  ALTER TABLE accounts ADD COLUMN terms_on TEXT;
  `,
  // The Visibilidade of the sign-up step (#2535): the day the Conta chose a
  // public or a private Perfil. A Conta of before it chooses on her next
  // visit, even with the Termos accepted.
  `
  ALTER TABLE accounts ADD COLUMN visibility_on TEXT;
  `,
  // Reprodução liberada (#2610): the Casas an admin let play. The Casas
  // that played before it stay on: one with a debrid key, or one a
  // Pessoa's document records a playback position in (`household: <slug>`
  // is only written there, in a flow mapping or a block). In the git store
  // the documents are not here, so only the debrid key counts. Their day is
  // the day of the decision (2026-12-21), a constant: a migration's text is
  // checksummed on every open, so it cannot take Today, and the day they
  // first played is not recorded anywhere.
  `
  CREATE TABLE household_playback (
    household TEXT PRIMARY KEY,
    enabled_on TEXT NOT NULL
  ) STRICT;
  INSERT INTO household_playback (household, enabled_on)
  SELECT household, '2026-12-21' FROM household_debrid;
  INSERT OR IGNORE INTO household_playback (household, enabled_on)
  SELECT slug, '2026-12-21' FROM (
    SELECT substr(path, 12, length(path) - 14) AS slug
    FROM documents WHERE path LIKE 'households/%.md'
  )
  WHERE EXISTS (
    SELECT 1 FROM documents, (SELECT ',' AS ending UNION SELECT '}' UNION SELECT char(10))
    WHERE path LIKE 'people/%.md'
      AND instr(CAST(body AS TEXT), 'playback_positions:') > 0
      AND instr(CAST(body AS TEXT), 'household: ' || slug || ending) > 0
  );
  `,
  // The Termos de reprodução (#2611): the version the Conta accepted last,
  // and the day. A Conta of before them is asked at her next play.
  `
  ALTER TABLE accounts ADD COLUMN playback_terms_version INTEGER;
  ALTER TABLE accounts ADD COLUMN playback_terms_on TEXT;
  `,
  // The Relatórios de falha (#2925): the day the strip about them was on
  // the Conta's screen, the day she closed it, and the day she turned the
  // automatic ones off. A Conta of before them has none, and sees the strip.
  `
  ALTER TABLE accounts ADD COLUMN failure_notice_shown_on TEXT;
  ALTER TABLE accounts ADD COLUMN failure_notice_closed_on TEXT;
  ALTER TABLE accounts ADD COLUMN failure_reports_off_on TEXT;
  `,
  // The Casa's password, shown back to a Dono member, and the Link da Casa
  // (#3205): sealed like the debrid key, and good only while `revision` is
  // the salt of the login in the Casa's document. The link is found by its
  // token's hash; the sealed token is for the Donos to see it again.
  `
  CREATE TABLE household_passwords (
    household TEXT PRIMARY KEY,
    revision TEXT NOT NULL,
    nonce TEXT NOT NULL,
    tag TEXT NOT NULL,
    ciphertext TEXT NOT NULL
  ) STRICT;
  CREATE TABLE household_links (
    household TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    revision TEXT NOT NULL,
    expires_on TEXT NOT NULL,
    nonce TEXT NOT NULL,
    tag TEXT NOT NULL,
    ciphertext TEXT NOT NULL
  ) STRICT;
  `,
  // The Chaves do Finder (#3448, ADR 0020), sealed like the debrid key, and
  // the Casas an admin authorized to use them. The authorization hangs on
  // Reprodução liberada: it goes when that is turned off.
  `
  CREATE TABLE platform_keys (
    service TEXT PRIMARY KEY CHECK (service IN ('real-debrid', 'torbox', 'alldebrid', 'premiumize')),
    position INTEGER NOT NULL,
    configured_on TEXT NOT NULL,
    nonce TEXT NOT NULL,
    tag TEXT NOT NULL,
    ciphertext TEXT NOT NULL
  ) STRICT;
  CREATE TABLE household_platform_key (
    household TEXT PRIMARY KEY REFERENCES household_playback (household) ON DELETE CASCADE,
    authorized_on TEXT NOT NULL
  ) STRICT;
  `,
  // One key per debrid service of a Casa, in the order a Dono member
  // chooses (#3447, ADR 0020). The key a Casa had, activated or not, is its
  // first.
  `
  CREATE TABLE household_debrid_keys (
    household TEXT NOT NULL,
    service TEXT NOT NULL CHECK (service IN ('real-debrid', 'torbox', 'alldebrid', 'premiumize')),
    position INTEGER NOT NULL,
    configured_on TEXT NOT NULL,
    nonce TEXT NOT NULL,
    tag TEXT NOT NULL,
    ciphertext TEXT NOT NULL,
    PRIMARY KEY (household, service)
  ) STRICT;
  INSERT INTO household_debrid_keys
    (household, service, position, configured_on, nonce, tag, ciphertext)
  SELECT household, service, 0, configured_on, nonce, tag, ciphertext
  FROM household_debrid;
  DROP TABLE household_debrid;
  ALTER TABLE household_debrid_keys RENAME TO household_debrid;
  `,
  // How many files each Casa opened through a Chave do Finder, by day
  // (#3452): kept for 90 days, with nothing of what or who.
  `
  CREATE TABLE platform_key_opens (
    household TEXT NOT NULL,
    day TEXT NOT NULL,
    opens INTEGER NOT NULL,
    PRIMARY KEY (household, day)
  ) STRICT;
  `,
  // The Conferências do arquivo through a Chave do Finder (#3456), counted
  // apart from the opens.
  `
  ALTER TABLE platform_key_opens ADD COLUMN checks INTEGER NOT NULL DEFAULT 0;
  `,
  // The wrong PINs of each profile and when it takes another (#3675), and
  // apart the ones typed with her own Conta. A table of its own, since the
  // image before it still writes `profile_pins` by position; a new PIN, or
  // none, takes the row with it.
  `
  CREATE TABLE profile_pin_attempts (
    person TEXT PRIMARY KEY REFERENCES profile_pins (person) ON DELETE CASCADE,
    wrong INTEGER NOT NULL,
    waits_until INTEGER NOT NULL,
    own_wrong INTEGER NOT NULL,
    own_waits_until INTEGER NOT NULL
  ) STRICT;
  `,
  // What TMDB's extras say of each Título acrescentado (#3808), as JSON: its
  // credits and its Brazilian certification, for a rebuild with no TMDB key.
  // NULL for a film added before it, until the engine asks TMDB.
  `
  ALTER TABLE catalog_additions ADD COLUMN extras TEXT;
  `,
  // The Pedidos da Chave do Finder (#4022): the Casas that wait for an
  // admin's answer, and since when. Nothing of who asked.
  `
  CREATE TABLE platform_key_requests (
    household TEXT PRIMARY KEY,
    requested_on TEXT NOT NULL
  ) STRICT;
  `,
  // The kinds of TV a title was watched whole on (#4028), and the first day.
  // Nothing of the Casa, the person or the title.
  `
  CREATE TABLE proven_tv_kinds (
    kind TEXT PRIMARY KEY,
    proven_on TEXT NOT NULL
  ) STRICT;
  `,
  // Whether each Título acrescentado is a film or a Série de TV (#4082):
  // only films joined before it.
  `
  ALTER TABLE catalog_additions ADD COLUMN kind TEXT NOT NULL DEFAULT 'film';
  `,
  // The Episódios TMDB gives an added show (#4083), as JSON. NULL for a film,
  // and for a show until TMDB lists them.
  `
  ALTER TABLE catalog_additions ADD COLUMN episodes TEXT;
  `,
]

/** A row of `catalog_additions`, without its extras and Episódios. */
const additionOfRow = (
  row: Record<string, SQLOutputValue>,
): CatalogAddition => ({
  tconst: String(row['tconst']),
  kind: row['kind'] === 'show' ? 'show' : 'film',
  tmdbId: Number(row['tmdb_id']),
  addedOn: String(row['added_on']),
  title: String(row['title']),
  originalTitle: String(row['original_title']),
  year: row['year'] === null ? null : Number(row['year']),
  poster: row['poster'] === null ? null : String(row['poster']),
})

// users.sqlite, opened and migrated (#465): the sqlite store's documents and, whichever store is on, the accounts
// (#497). Every open applies the migrations of `users-schema/` the file lacks; its version is `PRAGMA
// user_version`.

/** How long a connection waits for another process's write lock. */
const BUSY_TIMEOUT_MS = 5000

const sqliteError = (cause: unknown) =>
  new SqliteError({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  })

export const openUsers = (pool: DatabasePool, path: string) =>
  Effect.try({
    try: () =>
      pool.take(path, (file) => {
        const db = new DatabaseSync(file, { timeout: BUSY_TIMEOUT_MS })
        try {
          observer?.opened('users', db)
          // A deleted row's bytes are zeroed, not left in a free page (#606).
          db.exec(
            'PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY; PRAGMA synchronous = NORMAL',
          )
          migrate(db, 'users.sqlite', USERS_MIGRATIONS)
        } catch (error) {
          db.close()
          throw error
        }
        return db
      }),
    catch: sqliteError,
  })

/** Return a lease only after rolling back any abandoned transaction. */
export const releaseUsers = (pool: DatabasePool) => (db: DatabaseSync) =>
  Effect.sync(() => pool.release(db))

// The accounts repository (#497): the rows of `accounts` and `person_access` in users.sqlite, whichever store holds
// the documents. A read borrows its own connection; a write holds `Sqlite`'s write lock and opens users.sqlite
// inside `BEGIN IMMEDIATE`, so it never runs inside a store transaction of this process (which would wait on its
// own lock).

/** Server only: the e-mail never goes to the browser. */
export interface Account {
  readonly id: string
  readonly googleSub: string
  /** The one Google gave at the last login, in lower case. */
  readonly email: string
  readonly createdOn: string
  /** Her own Pessoa's slug (`self`). */
  readonly person: string
}

export type AccessRole = 'self' | 'keeper'

export interface PersonAccess {
  readonly person: string
  readonly role: AccessRole
}

/** users.sqlite for one use; a SQLite failure is a defect. */
const withAccountConnection = <A, R>(
  step: (db: DatabaseSync) => Effect.Effect<A, EngineError, R>,
) =>
  Effect.gen(function* () {
    const env = yield* Environment
    const path = yield* env.path('users')
    return yield* Effect.acquireUseRelease(
      openUsers(env.usersPool, path),
      step,
      releaseUsers(env.usersPool),
    ).pipe(Effect.catchTag('SqliteError', Effect.die))
  })

/** Check mutable permissions under the same write lock as the update. */
export const writeAccounts = <A, R = never>(
  step: (db: DatabaseSync) => A,
  check?: Effect.Effect<unknown, EngineError, R>,
) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.exclusive(
      withAccountConnection((db) =>
        Effect.gen(function* () {
          db.exec('BEGIN IMMEDIATE')
          if (check)
            yield* Effect.provideService(check, CurrentTransaction, {
              db,
              paths: new Set<string>(),
            })
          const result = step(db)
          db.exec('COMMIT')
          return result
        }),
      ),
    ),
  )

/** A step on users.sqlite from inside a `DataStore` transaction, whose lock
 * the caller holds. With the sqlite store it commits with the documents, or
 * not at all; with git, whose documents are not there, on its own. */
export const accountsWithin = <A>(step: (db: DatabaseSync) => A) =>
  Effect.flatMap(CurrentTransaction, (tx) =>
    tx !== null
      ? Effect.sync(() => step(tx.db))
      : withAccountConnection((db) =>
          Effect.sync(() => {
            db.exec('BEGIN IMMEDIATE')
            const result = step(db)
            db.exec('COMMIT')
            return result
          }),
        ),
  )

/** `accountsWithin` for what must go with the documents; nothing to do
 * while there is no users.sqlite. */
export const eraseWithin = (step: (db: DatabaseSync) => void) =>
  Effect.gen(function* () {
    if (yield* existingUsers) yield* accountsWithin(step)
  })

export const readAccounts = <A>(step: (db: DatabaseSync) => A) =>
  withAccountConnection((db) => Effect.sync(() => step(db)))

type EditReceipt = { payload: string; destination: string }
/** `email`: of the account that wrote; empty when someone else opened her profile (#3680), and it is then her own. */
type EditKey = { person: string; email: string; operation: string }
const EDIT_ACCOUNT = "(email=? OR (?='' AND accounts.person=?))"

export const editReceipt = ({ person, email, operation }: EditKey) =>
  readAccounts(
    (db) =>
      (db
        .prepare(
          'SELECT payload,destination FROM edit_receipts JOIN accounts ON accounts.id=edit_receipts.account WHERE edit_receipts.person=? AND ' +
            EDIT_ACCOUNT +
            ' AND operation=?',
        )
        .get(person, email, email, person, operation) as
        | EditReceipt
        | undefined) ?? null,
  )

/** False when there is no such account; a Pessoa without a Conta has none. */
export const saveEditReceipt = (
  { person, email, operation }: EditKey,
  { payload, destination }: EditReceipt,
) =>
  writeAccounts(
    (db) =>
      db
        .prepare(
          'INSERT INTO edit_receipts SELECT ?,id,?,?,? FROM accounts WHERE ' +
            EDIT_ACCOUNT,
        )
        .run(person, operation, payload, destination, email, email, person)
        .changes === 1,
  )

const accountOf = (row: Record<string, unknown> | undefined): Account | null =>
  row === undefined
    ? null
    : {
        id: String(row['id']),
        googleSub: String(row['google_sub']),
        email: String(row['email']),
        createdOn: String(row['created_on']),
        person: String(row['person']),
      }

const SELECT = 'SELECT id, google_sub, email, created_on, person FROM accounts'

export const accountBySub = (db: DatabaseSync, sub: string) =>
  accountOf(db.prepare(`${SELECT} WHERE google_sub = ?`).get(sub))

export const accountById = (db: DatabaseSync, id: string) =>
  accountOf(db.prepare(`${SELECT} WHERE id = ?`).get(id))

export const accountByEmail = (db: DatabaseSync, email: string) =>
  accountOf(db.prepare(`${SELECT} WHERE email = ?`).get(email))

/** The account that is the Pessoa (`self`), if any. */
export const accountByPerson = (db: DatabaseSync, person: string) =>
  accountOf(db.prepare(`${SELECT} WHERE person = ?`).get(person))

/** Whether an account already is the Pessoa, or reserved her slug. */
export const personTaken = (db: DatabaseSync, person: string) =>
  db.prepare('SELECT 1 FROM accounts WHERE person = ?').get(person) !==
  undefined

/** Keeps the e-mail Google gives now, unless another account has it. */
export const updateEmail = (db: DatabaseSync, id: string, email: string) =>
  db
    .prepare(
      'UPDATE accounts SET email = ?1 WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM accounts WHERE email = ?1 AND id <> ?2)',
    )
    .run(email, id)

/** `beforeSignUp`: the account of a Dono of before sign-up (#815). */
export const insertAccount = (
  db: DatabaseSync,
  account: Account,
  beforeSignUp = false,
) => {
  db.prepare(
    'INSERT INTO accounts (id, google_sub, email, created_on, person, before_sign_up) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    account.id,
    account.googleSub,
    account.email,
    account.createdOn,
    account.person,
    beforeSignUp ? 1 : 0,
  )
  grantRole(db, account.id, account.person, 'self')
}

export const grantRole = (
  db: DatabaseSync,
  account: string,
  person: string,
  role: AccessRole,
) =>
  db
    .prepare('INSERT OR IGNORE INTO person_access VALUES (?, ?, ?)')
    .run(person, account, role)

/** Whether no sign-up account has Acesso to the Pessoa: she is of before
 * sign-up, or only Donos of before sign-up look after her (#815). */
export const keptBeforeSignUp = (db: DatabaseSync, person: string) =>
  db
    .prepare(
      'SELECT 1 FROM person_access JOIN accounts ON accounts.id = person_access.account WHERE person_access.person = ? AND accounts.before_sign_up = 0',
    )
    .get(person) === undefined

export const accessOf = (
  db: DatabaseSync,
  account: string,
): ReadonlyArray<PersonAccess> =>
  db
    .prepare(
      'SELECT person, role FROM person_access WHERE account = ? ORDER BY role DESC, person',
    )
    .all(account)
    .map((row) => ({
      person: String(row['person']),
      role: row['role'] === 'self' ? 'self' : 'keeper',
    }))

// Everything that reads or writes filmes-dados goes through here: the documents of the user data, keyed by their
// path relative to filmes-dados (`people/<slug>.md`, `sessions/<id>.md`, `imports/<slug>/<file>`), and the
// transaction that writes them (ADR 0005). The codecs (`people/people.ts`, `sessions/file.ts`,
// `imports/stored.ts`...) turn a document into a Pessoa, a Session or an import file; a new kind of user data is a
// new codec under a new path prefix, nothing else.
//
//     const store = yield* DataStore
//     const text = yield* store.read('people/bruno.md')    // null if none
//     const paths = yield* store.list('sessions')          // 'sessions/x.md'...
//     yield* store.transaction({ author, message: 'veto bruno: terror' }, (db) =>
//       Effect.gen(function* () {
//         yield* store.write('people/bruno.md', text)     // or bytes
//         yield* db.run('INSERT ...')                     // same transaction
//       }),
//     )
//
// `read` gives the text (strict UTF-8), `readBytes` the bytes of an import file, `remove` deletes (a missing one is
// fine), `locate` names where a document is for an error message, and `ready` fails with `missing_data` when
// filmes-dados is not there. A path that leaves filmes-dados is `invalid_usage`; without `FILMES_DADOS` every call
// is `missing_config`. Only `src/data/` touches the data folder (a test guards it).
//
// This is the git store: filmes-dados as a folder (`folder.ts`), committed. The lock is `Sqlite.write`'s: one write
// at a time per process, database writes included. Inside a transaction, in order: the work tree must start clean
// (what is left of a write that never committed, e.g. a process killed halfway, is set aside in `git stash`, never
// deleted); the use writes the documents and the database; `git add -A` and one commit, authored and committed by
// the Pessoa who asked; then SQLite's COMMIT. A use or a commit that fails restores the work tree to HEAD (only
// that write's changes are there) and the database rolls back. A commit is never undone: once it exists the write
// counts, pushed or not.
//
// The push runs outside the lock, in a background fiber kicked by each write (`push.ts`). `status` gives what the
// admin banner needs.
//
// filmes-dados is committed to only when it is the top of its own git repository. Otherwise (the test fixture, a
// copy of it, the Python developer's `tests/fixture/dados` inside this repository) a transaction only takes the
// lock: no commit, no push. With `FILMES_DATA_REMOTE` set, a data folder that is not a repository is an error.

/** Who a commit is by: the logged-in Pessoa, from her frontmatter. */
export interface Author {
  readonly name: string
  readonly email: string
}

/** A Pessoa as a commit's author. One without `email:` signs with an empty
 * one (only a Dono, who has it, logs in). */
export const authorOf = (person: Person): Author => ({
  name: person.name,
  email: person.email ?? '',
})

/** The author of a write no logged-in Pessoa asked for: the command line,
 * a script. */
export const ENGINE_AUTHOR: Author = { name: 'filmes', email: '' }

export interface WriteOptions extends WriteScopedOptions {
  readonly author: Author
  /** The commit message: what the action was. */
  readonly message: string
}

/** The git author and committer of a commit by `author`. */
export const identity = (author: Author): Record<string, string> => ({
  GIT_AUTHOR_NAME: author.name,
  GIT_AUTHOR_EMAIL: author.email,
  GIT_COMMITTER_NAME: author.name,
  GIT_COMMITTER_EMAIL: author.email,
})

const changes = (root: string) =>
  Effect.map(
    git(root, ['status', '--porcelain', '-z', '--untracked-files=all']),
    (out) => out !== '',
  )

/** What a write that never committed left in the work tree goes to
 * `git stash`, so nothing is lost and the tree is clean. */
const setAside = (root: string, author: Author) =>
  Effect.gen(function* () {
    if (!(yield* changes(root))) return
    const now = new Date(yield* Clock.currentTimeMillis).toISOString()
    yield* git(
      root,
      [
        'stash',
        'push',
        '--include-untracked',
        '--quiet',
        '-m',
        `filmes: changes left outside a commit, set aside at ${now}`,
      ],
      identity(author),
    )
  })

/** Back to HEAD: the tree was clean when the write began, so only its
 * changes go. */
const discard = (root: string) =>
  git(root, ['reset', '--quiet', '--hard', 'HEAD']).pipe(
    Effect.andThen(git(root, ['clean', '--quiet', '-d', '--force'])),
    Effect.ignore,
  )

/** Stages everything and commits it, by `options.author`; false when
 * there was nothing to commit. */
const commit = (root: string, options: WriteOptions) =>
  Effect.gen(function* () {
    yield* git(root, ['add', '--all'])
    const staged = yield* runGit(root, ['diff', '--cached', '--quiet'])
    if (staged.code === 0) return false
    yield* git(
      root,
      ['commit', '--quiet', '--no-verify', '-m', options.message],
      identity(options.author),
    )
    return true
  })

/** Inside the lock: the use, then one commit of what it changed. */
const committed = <A, E, R>(
  openRepo: Effect.Effect<Repo, EngineError>,
  options: WriteOptions,
  use: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const repo = yield* openRepo
    if (!repo.git) return yield* use
    yield* setAside(repo.root, options.author)
    return yield* use.pipe(
      Effect.tap(() => commit(repo.root, options)),
      Effect.onError(() => discard(repo.root)),
    )
  })

/** What `DataStore` gives; see the header. */
export interface DataStoreShape {
  /** A read-only snapshot of Markdown folders, when the store can batch them. */
  readonly markdown?: (
    folders: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, string>, EngineError>
  /** The document's text, or null when there is none. */
  readonly read: (path: string) => Effect.Effect<string | null, EngineError>
  /** The document's bytes (an import file), or null when there is none. */
  readonly readBytes: (
    path: string,
  ) => Effect.Effect<Uint8Array | null, EngineError>
  /** Every document under the prefix (a folder), by its path, in code
   * point order; none when the folder is empty or missing. */
  readonly list: (
    prefix: string,
  ) => Effect.Effect<ReadonlyArray<string>, EngineError>
  /** Writes the document whole, text or bytes; a reader never sees half
   * of it. Inside a `transaction`, so it is committed. */
  readonly write: (
    path: string,
    content: string | Uint8Array,
  ) => Effect.Effect<void, EngineError>
  /** Deletes the document; one that is not there is fine. */
  readonly remove: (path: string) => Effect.Effect<void, EngineError>
  /** Folder changes outside users.sqlite, for the login cache. */
  readonly fileVersion?: (
    path: string,
  ) => Effect.Effect<string | null, EngineError>
  /** Where the document is, for an error message. */
  readonly locate: (path: string) => Effect.Effect<string, EngineError>
  /** Fails with `missing_data` when filmes-dados is not there. */
  readonly ready: Effect.Effect<void, EngineError>
  /** The Títulos acrescentados (ADR 0018), in tconst order. */
  readonly catalogAdditions: Effect.Effect<
    ReadonlyArray<CatalogAddition>,
    EngineError
  >
  readonly addedEpisodes: (
    show: string,
  ) => Effect.Effect<ReadonlyArray<AddedEpisode>, EngineError>
  /** The same list with the extras each film keeps; only what writes the
   * Catálogo or exports the list needs them. */
  readonly keptAdditions: Effect.Effect<
    ReadonlyArray<KeptAddition>,
    EngineError
  >
  /** Puts the films on the list of the Títulos acrescentados; a tconst
   * already there keeps its entry, and takes the extras if they say more (`mergedAdditions`). Inside a `transaction`, so it commits
   * with the Catálogo rows the use writes. */
  readonly addToCatalog: (
    additions: ReadonlyArray<AdditionToKeep>,
  ) => Effect.Effect<void, EngineError>
  /** Replaces the Episódios of the added shows, by tconst (#4083); a show off
   * the list is left out. Inside a `transaction`, as `addToCatalog`. */
  readonly keepEpisodes: (
    episodes: ReadonlyMap<string, ReadonlyArray<AddedEpisode>>,
  ) => Effect.Effect<void, EngineError>
  /** Runs `use` under the write lock, then commits what it changed in
   * filmes-dados, and queues the push. */
  readonly transaction: <A, E, R>(
    options: WriteOptions,
    use: (db: Connection) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | EngineError | SqliteError | GitError, R>
  /** As `transaction`, for documents the derived database only mirrors (a
   * Pessoa): without a database file, `use` gets null and only the
   * documents are written and committed, as Python's `sincronizar` skips a
   * missing database. */
  readonly transactionFiles: <A, E, R>(
    options: WriteOptions,
    use: (db: Connection | null) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | EngineError | SqliteError | GitError, R>
  /** Where users.sqlite is: its file and its last change (#1800). Only the
   * sqlite store has one; the git store says nothing, and the start-up
   * reload then always runs. */
  readonly state?: Effect.Effect<StoreState, EngineError>
  /** `state`, and the last change up to it that changes what `scope`
   * reads, by the paths each recorded; undefined when it is too far back
   * to look for (#3429). */
  readonly stateFor?: (
    scope: CacheScope,
  ) => Effect.Effect<StoreState & { readonly touched?: number }, EngineError>
  /** Pushes what is queued, now, after any push already running. A
   * failure is recorded in the status, not returned. */
  readonly push: Effect.Effect<PushStatus>
  /** The queue as it is. */
  readonly status: Effect.Effect<PushStatus>
  /** The in-memory failure state for the admin banner, with no git forks. */
  readonly alertStatus: Effect.Effect<PushStatus>
}

const CurrentGitPaths = Context.Reference<Set<string> | null>(
  '@filmes/engine/data/DataStore/CurrentGitPaths',
  {
    defaultValue: () => null,
  },
)

const trackGitPath = (path: string) =>
  Effect.flatMap(CurrentGitPaths, (paths) =>
    Effect.sync(() => {
      paths?.add(path)
    }),
  )

const withGitPaths = <A, E, R>(
  openRepo: Parameters<typeof committed>[0],
  options: Parameters<typeof committed>[1],
  paths: Set<string>,
  effect: Effect.Effect<A, E, R>,
) =>
  Effect.provideService(
    committed(openRepo, options, effect),
    CurrentGitPaths,
    paths,
  )

function folderCatalog(
  documents: ReturnType<typeof folderDocuments>,
): Pick<
  DataStoreShape,
  | 'keptAdditions'
  | 'addedEpisodes'
  | 'catalogAdditions'
  | 'addToCatalog'
  | 'keepEpisodes'
> {
  const keptAdditions = Effect.flatMap(
    documents.read(CATALOG_ADDITIONS_PATH),
    (text) => (text === null ? Effect.succeed([]) : parseAdditions(text)),
  )
  const writeAdditions = (additions: ReadonlyArray<KeptAddition>) =>
    Effect.andThen(
      documents.write(CATALOG_ADDITIONS_PATH, formatAdditions(additions)),
      trackGitPath(CATALOG_ADDITIONS_PATH),
    )
  return {
    keptAdditions,
    addedEpisodes: (show) =>
      Effect.map(
        keptAdditions,
        (list) => list.find((entry) => entry.tconst === show)?.episodes ?? [],
      ),
    catalogAdditions: Effect.map(keptAdditions, (kept) =>
      kept.map(bareAddition),
    ),
    addToCatalog: (additions) =>
      Effect.flatMap(keptAdditions, (kept) => {
        const merged = mergedAdditions(kept, additions)
        return merged === kept ? Effect.void : writeAdditions(merged)
      }),
    keepEpisodes: (episodes) =>
      Effect.flatMap(keptAdditions, (kept) =>
        writeAdditions(withEpisodes(kept, episodes)),
      ),
  }
}

export class DataStore extends Context.Service<DataStore, DataStoreShape>()(
  '@filmes/engine/data/DataStore',
) {
  /** filmes-dados as a folder, committed to git when it is a repository. */
  static readonly git: Layer.Layer<DataStore, never, Environment | Sqlite> =
    Layer.effect(
      DataStore,
      Effect.gen(function* () {
        const env = yield* Environment
        const sqlite = yield* Sqlite
        const documents = folderDocuments(env)
        const pusher = yield* makePusher(env)

        return DataStore.of({
          ...documents,
          ...folderCatalog(documents),
          write: (path, content) =>
            documents
              .write(path, content)
              .pipe(Effect.tap(() => trackGitPath(path))),
          remove: (path) =>
            documents.remove(path).pipe(Effect.tap(() => trackGitPath(path))),
          transaction: (options, body) => {
            const paths = new Set<string>()
            const run = (db: Connection) =>
              withGitPaths(pusher.openRepo, options, paths, body(db))
            return sqlite
              .writeScoped(() => paths, run, options)
              .pipe(Effect.tap(() => pusher.kick))
          },
          transactionFiles: (options, body) =>
            Effect.gen(function* () {
              const paths = new Set<string>()
              const database = yield* env.path('database')
              const run = (db: Parameters<typeof body>[0]) =>
                withGitPaths(pusher.openRepo, options, paths, body(db))
              if (yield* Effect.sync(() => existsSync(database)))
                return yield* sqlite.writeScoped(() => paths, run, options)
              return yield* sqlite.exclusiveScoped(() => paths, run(null))
            }).pipe(Effect.tap(() => pusher.kick)),
          push: pusher.push,
          status: pusher.status,
          alertStatus: pusher.alertStatus,
        })
      }),
    )
}

/** The push queue now, for an edge that shows it (the admin's Operações
 * screen). */
export const pushStatus: Effect.Effect<PushStatus, never, DataStore> =
  Effect.gen(function* () {
    return yield* (yield* DataStore).status
  })

/** The in-memory push failure state for the admin banner, without running
 * git subprocesses. */
export const pushAlertStatus: Effect.Effect<PushStatus, never, DataStore> =
  Effect.gen(function* () {
    return yield* (yield* DataStore).alertStatus
  })

/** A push attempt now, after any one already running ("tentar de novo"). */
export const pushNow: Effect.Effect<PushStatus, never, DataStore> = Effect.gen(
  function* () {
    return yield* (yield* DataStore).push
  },
)

/** Whether the store answers a read (`/saude`, #483): how many documents
 * `people/` has. A missing folder answers 0; an unreadable users.sqlite
 * fails. */
export const storeAnswers: Effect.Effect<number, EngineError, DataStore> =
  Effect.gen(function* () {
    return (yield* (yield* DataStore).list('people')).length
  })

/** Scope a batch to one read. Never retain a document after the request. */
export const withMarkdown = <A, E, R>(
  folders: readonly string[],
  read: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    if (!store.markdown) return yield* read
    const files = yield* store.markdown(folders)
    return yield* Effect.provideService(read, DataStore, {
      ...store,
      list: (folder) =>
        folders.includes(folder)
          ? Effect.succeed(
              [...files.keys()].filter((path) => path.startsWith(folder + '/')),
            )
          : store.list(folder),
      read: (path) =>
        folders.some((folder) => path.startsWith(folder + '/')) &&
        (path.endsWith('.md') || path.endsWith('.deleted'))
          ? Effect.succeed(files.get(path) ?? null)
          : store.read(path),
    })
  })

// What "Excluir minha conta" (#606) takes out of users.sqlite besides the documents (research #590): the Conta and
// every Acesso to the Pessoas that went, her name and e-mail in the `changes` trail, and the message of each change
// that touched only documents that went. Then a row in `erasures` per document, by hash, for a restored copy to
// forget her again, and a checkpoint that empties the WAL, so with `secure_delete` (`users-db.ts`) her bytes are in
// no page of the file.

/** What a deleted Pessoa is called where she stays: in another Conta's
 * Session, and in the `changes` she wrote. */
export const DELETED_NAME = 'Pessoa excluída'

/** The slug that stands for her there. No Pessoa ever gets it (#3205). */
export const DELETED_SLUG = 'pessoa-excluida'

/** Whether a slug is one of a deleted Pessoa. */
export const isDeletedSlug = (slug: string): boolean =>
  slug === DELETED_SLUG || /^pessoa-excluida-\d+$/u.test(slug)

/** Whether a document's text has the slug as a word of its own: for a
 * document nothing else can be read from. */
export const namesSlug = (text: string, slug: string): boolean =>
  new RegExp(`(?<![a-z0-9-])${slug}(?![a-z0-9-])`, 'u').test(text)

/** The message of the deletion's own change, without her name. */
export const DELETION_MESSAGE = 'conta excluída'

/** The message of a change about documents that are gone. */
const ERASED_MESSAGE = 'excluído'

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

interface AccountErasure {
  readonly account: string
  /** Her e-mail, as `changes` signs her writes. */
  readonly email: string
  /** The slugs and names of the Pessoas that went, to scrub from the
   * messages of the changes that stay. */
  readonly words: readonly string[]
  /** The Pessoas that went, by slug. */
  readonly people: readonly string[]
  /** The documents removed. */
  readonly paths: readonly string[]
  /** When, as the `changes` rows have it. */
  readonly at: string
}

/** Every whole-word mention of one of the words, as "Pessoa excluída". */
export const scrubWords = (text: string, words: readonly string[]) =>
  words
    .filter((word) => word !== '')
    .reduce(
      (out, word) =>
        out.replace(
          new RegExp(
            `(?<![\\p{L}\\p{N}_])${word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?![\\p{L}\\p{N}_])`,
            'gu',
          ),
          DELETED_NAME,
        ),
      text,
    )

/** Her writes lose her name and e-mail; a change about documents that are
 * all gone loses its message; any other names her no more. */
const scrubChanges = (db: DatabaseSync, erasure: AccountErasure) => {
  const removed = new Set(erasure.paths)
  const update = db.prepare(
    'UPDATE changes SET author_name = ?, author_email = ?, message = ? WHERE id = ?',
  )
  for (const row of db
    .prepare(
      'SELECT id, author_name, author_email, message, paths FROM changes WHERE message <> ?',
    )
    .all(DELETION_MESSAGE)) {
    const hers = row['author_email'] === erasure.email
    const paths: unknown = JSON.parse(String(row['paths']))
    const gone =
      Array.isArray(paths) &&
      paths.length > 0 &&
      paths.every((path) => removed.has(String(path)))
    const message = String(row['message'])
    const next = {
      name: hers ? DELETED_NAME : String(row['author_name']),
      email: hers ? '' : String(row['author_email']),
      message:
        hers || gone ? ERASED_MESSAGE : scrubWords(message, erasure.words),
    }
    if (hers || gone || next.message !== message)
      update.run(next.name, next.email, next.message, Number(row['id']))
  }
}

/** Every table that keeps a row of a Casa by its slug. A new one goes here,
 * or the next Casa of that slug gets the row. */
const HOUSEHOLD_TABLES = [
  'household_debrid',
  'household_deepl',
  'household_opensubtitles',
  'household_access',
  'household_passwords',
  'household_links',
  'household_platform_key',
  'platform_key_opens',
  'platform_key_requests',
  'household_playback',
]

/** Drops what the Casas keep outside their documents. */
export const eraseHouseholds = (
  db: DatabaseSync,
  households: readonly string[],
) => {
  for (const table of HOUSEHOLD_TABLES)
    for (const household of households)
      db.prepare(`DELETE FROM ${table} WHERE household = ?`).run(household)
}

/** Drops the rows of the Pessoas: a slug may come back as someone else. */
export const erasePeople = (db: DatabaseSync, people: readonly string[]) => {
  for (const table of ['person_access', 'claim_links'])
    for (const person of people)
      db.prepare(`DELETE FROM ${table} WHERE person = ?`).run(person)
}

/** Takes the Conta out of users.sqlite, in the transaction that takes out
 * her documents. `emptyWal` follows its commit. */
export const eraseAccountRows = (db: DatabaseSync, erasure: AccountErasure) => {
  erasePeople(db, erasure.people)
  db.prepare('DELETE FROM person_access WHERE account = ?').run(erasure.account)
  db.prepare('DELETE FROM accounts WHERE id = ?').run(erasure.account)
  scrubChanges(db, erasure)
  const record = db.prepare(
    'INSERT INTO erasures (at, account_hash, path_hash) VALUES (?, ?, ?)',
  )
  const account = sha256(erasure.account)
  record.run(erasure.at, account, null)
  for (const path of erasure.paths)
    record.run(erasure.at, account, sha256(path))
}

/** Empties the WAL, where what was erased may still be. */
export const emptyWal = readAccounts((db) =>
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)'),
)

// The sqlite store (#465, `FILMES_DATA_STORE=sqlite`): the documents of filmes-dados as rows of users.sqlite
// (`FILMES_USERS_DB`), the exact text or bytes the git store would write at each path, so the codecs and `rebuild`
// read them as they are and the export is a plain dump.
//
// users.sqlite is in WAL mode: a read borrows its own connection and never waits for a writer. A transaction holds
// `Sqlite`'s write lock (one write at a time per process, so `BEGIN IMMEDIATE` never waits on this process), opens
// users.sqlite inside `BEGIN IMMEDIATE` and hands it to the use: its `write`, `remove`, `read` and `list` go
// through that connection and see what it wrote. When the use succeeds, one row in `changes` (who, what for, which
// paths; the audit trail that replaces `git log`) and the users COMMIT, then the derived database's. A crash
// between the two COMMITs leaves the derived database behind, and the start-up reload (`reload.ts`), which reads
// through this store, heals it. A use that fails rolls both back.
//
// A `write` or `remove` outside a transaction is one of its own, by the engine. No write commits to git: the
// nightly export takes the documents to filmes-dados in one commit (#480, `nightly.ts`), and the push queue
// (`push.ts`) is that clone's, as under the git store.
//
// The schema is `users-schema/`, migrated on every open (`users-db.ts`).

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const encoder = new TextEncoder()

/** The transaction a fiber is in: its connection and the paths it
 * changed. */
interface Transaction {
  readonly db: DatabaseSync
  readonly paths: Set<string>
}

const CurrentTransaction = Context.Reference<Transaction | null>(
  '@filmes/engine/data/SqliteStore/CurrentTransaction',
  {
    defaultValue: () => null,
  },
)

/** How far back `lastTouching` looks: reading more of them would cost
 * a home load what it saves. */
const CHANGES_READ = 5000

/** The last change up to `until` that changes what `scope` reads; 0 when
 * none ever did, undefined when none did in the last `CHANGES_READ`. */
const lastTouching = (
  db: DatabaseSync,
  scope: CacheScope,
  until: number,
): number | undefined => {
  const rows = db
    .prepare('SELECT id, paths FROM changes WHERE id <= ? ORDER BY id DESC')
    .iterate(until)
  let left = CHANGES_READ
  for (const row of rows) {
    if (left-- === 0) return undefined
    const paths = JSON.parse(String(row['paths'])) as string[]
    if (paths.some((path) => touchesScope(scope, path)))
      return Number(row['id'])
  }
  return 0
}

const makeSqliteStore = Effect.gen(function* () {
  const env = yield* Environment
  const sqlite = yield* Sqlite
  const usersPath = env.path('users')
  const pusher = yield* makePusher(env)

  /** A connection of one's own for one use. */
  const withUsers = <A, E>(use: (db: DatabaseSync) => Effect.Effect<A, E>) =>
    Effect.acquireUseRelease(
      Effect.flatMap(usersPath, (path) => openUsers(env.usersPool, path)),
      use,
      releaseUsers(env.usersPool),
    )

  /** The transaction's connection, or one of its own. A SQLite failure
   * here is a defect: the shape gives reads only `EngineError`. */
  const reading = <A>(use: (db: DatabaseSync) => A) =>
    Effect.flatMap(CurrentTransaction, (tx) =>
      tx === null
        ? withUsers((db) => Effect.sync(() => use(db))).pipe(
            Effect.catchTag('SqliteError', Effect.die),
          )
        : Effect.sync(() => use(tx.db)),
    )

  const now = Effect.map(Clock.currentTimeMillis, (millis) =>
    new Date(millis).toISOString(),
  )

  /** After both COMMITs: the derived database holds users.sqlite up to
   * `after` if it held it up to `before` (`RestartStore`, #1800). */
  const advanceMark = (changes: { before: number; after: number }) =>
    Effect.gen(function* () {
      const path = yield* usersPath
      yield* (yield* RestartStore).advance(
        fileIdentity(path),
        changes.before,
        changes.after,
      )
    })

  /** Runs `use` with users.sqlite inside `BEGIN IMMEDIATE`, then records
   * it in `changes` and commits. The caller holds the write lock. */
  /** The last change of users.sqlite, in a connection to it. */
  const lastChange = (db: DatabaseSync) =>
    Number(
      db.prepare('SELECT coalesce(max(id), 0) AS id FROM changes').get()?.[
        'id'
      ] ?? 0,
    )

  const committed = <A, E, R>(
    options: WriteOptions,
    use: Effect.Effect<A, E, R>,
    paths: Set<string> = new Set(),
    changes: { before: number; after: number } = { before: 0, after: 0 },
  ) =>
    Effect.acquireUseRelease(
      Effect.flatMap(usersPath, (path) => openUsers(env.usersPool, path)),
      (db) =>
        Effect.gen(function* () {
          yield* Effect.try({
            try: () => {
              db.exec('BEGIN IMMEDIATE')
              changes.before = lastChange(db)
            },
            catch: sqliteError,
          })
          const tx: Transaction = { db, paths }
          const result = yield* Effect.provideService(
            use,
            CurrentTransaction,
            tx,
          )
          const at = yield* now
          yield* Effect.try({
            try: () => {
              if (tx.paths.size > 0)
                db.prepare(
                  'INSERT INTO changes (at, author_name, author_email, message, paths) VALUES (?, ?, ?, ?, ?)',
                ).run(
                  at,
                  options.author.name,
                  options.author.email,
                  options.message,
                  JSON.stringify([...tx.paths].sort()),
                )
              changes.after = lastChange(db)
              db.exec('COMMIT')
            },
            catch: sqliteError,
          })
          return result
        }),
      releaseUsers(env.usersPool),
    )

  /** A change: in the current transaction, or in one of its own. */
  const changing = (
    path: string,
    message: string,
    change: (db: DatabaseSync, path: string, at: string) => boolean,
  ): Effect.Effect<void, EngineError> =>
    Effect.gen(function* () {
      const clean = yield* documentPath(path)
      if (clean === '')
        return yield* engineError(
          'invalid_usage',
          `caminho de documento vazio: '${path}'`,
        )
      const at = yield* now
      const tx = yield* CurrentTransaction
      if (tx !== null) {
        if (change(tx.db, clean, at)) tx.paths.add(clean)
        return
      }
      const paths = new Set<string>()
      yield* sqlite
        .exclusiveScoped(
          () => paths,
          committed(
            { author: ENGINE_AUTHOR, message: `${message} ${clean}` },
            Effect.flatMap(CurrentTransaction, (own) =>
              Effect.sync(() => {
                if (own !== null && change(own.db, clean, at))
                  own.paths.add(clean)
              }),
            ),
            paths,
          ),
        )
        .pipe(Effect.catchTag('SqliteError', Effect.die))
    })

  const readBytes = (path: string) =>
    Effect.flatMap(documentPath(path), (clean) =>
      reading((db): Uint8Array | null => {
        const row = db
          .prepare('SELECT body FROM documents WHERE path = ?')
          .get(clean)
        return row === undefined ? null : (row['body'] as Uint8Array)
      }),
    )

  return DataStore.of({
    locate: (path) =>
      Effect.gen(function* () {
        const clean = yield* documentPath(path)
        const users = yield* usersPath
        return clean === '' ? users : clean
      }),
    ready: Effect.asVoid(usersPath),
    catalogAdditions: reading((db) =>
      db
        .prepare(
          `SELECT tconst, kind, tmdb_id, added_on, title, original_title, year, poster
           FROM catalog_additions ORDER BY tconst`,
        )
        .all()
        .map(additionOfRow),
    ),
    addedEpisodes: (show) =>
      reading((db) => {
        const row = db
          .prepare('SELECT episodes FROM catalog_additions WHERE tconst = ?')
          .get(show)
        return row?.['episodes'] == null
          ? []
          : (JSON.parse(String(row['episodes'])) as AddedEpisode[])
      }),
    keptAdditions: reading((db) =>
      db
        .prepare('SELECT * FROM catalog_additions ORDER BY tconst')
        .all()
        .map((row): KeptAddition => ({
          ...additionOfRow(row),
          extras:
            row['extras'] === null
              ? null
              : (JSON.parse(String(row['extras'])) as AddedExtras),
          episodes:
            row['episodes'] === null
              ? null
              : (JSON.parse(String(row['episodes'])) as AddedEpisode[]),
        })),
    ),
    // The list's path names the change in `changes` and in the cache scopes
    // (`Sqlite`), as a document's would.
    addToCatalog: (additions) =>
      changing(CATALOG_ADDITIONS_PATH, 'add', (db) => {
        const insert = db.prepare(
          `INSERT INTO catalog_additions
             (tconst, kind, tmdb_id, added_on, title, original_title, year, poster, extras, episodes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (tconst) DO UPDATE SET extras = excluded.extras
           WHERE excluded.extras IS NOT NULL AND (catalog_additions.extras IS NULL OR (
             catalog_additions.extras ->> 'certificationBr' IS NULL
             AND excluded.extras ->> 'certificationBr' IS NOT NULL))`,
        )
        let added = 0
        for (const a of sortedAdditions(additions))
          added += Number(
            insert.run(
              a.tconst,
              a.kind,
              a.tmdbId,
              a.addedOn,
              a.title,
              a.originalTitle,
              a.year,
              a.poster,
              a.extras ? JSON.stringify(a.extras) : null,
              a.episodes ? JSON.stringify(a.episodes) : null,
            ).changes,
          )
        return added > 0
      }),
    keepEpisodes: (episodes) =>
      changing(CATALOG_ADDITIONS_PATH, 'episodes', (db) => {
        const update = db.prepare(
          'UPDATE catalog_additions SET episodes = ? WHERE tconst = ?',
        )
        let changed = 0
        for (const [show, listed] of episodes)
          changed += Number(update.run(JSON.stringify(listed), show).changes)
        return changed > 0
      }),
    markdown: (folders) =>
      reading((db) => {
        const ranges = folders.map(() => '(path > ? AND path < ?)').join(' OR ')
        const rows = db
          .prepare(
            `SELECT path, body FROM documents WHERE (${ranges}) AND (path GLOB '*.md' OR path GLOB '*.deleted') ORDER BY path`,
          )
          .all(...folders.flatMap((folder) => [folder + '/', folder + '0']))
        return new Map(
          rows.map((row) => [
            String(row['path']),
            utf8.decode(row['body'] as Uint8Array),
          ]),
        )
      }),
    readBytes,
    read: (path) =>
      Effect.map(readBytes(path), (bytes) =>
        bytes === null ? null : utf8.decode(bytes),
      ),
    list: (prefix) =>
      Effect.flatMap(documentPath(prefix), (clean) =>
        reading((db) =>
          (clean === ''
            ? db.prepare('SELECT path FROM documents ORDER BY path').all()
            : db
                .prepare(
                  'SELECT path FROM documents WHERE path > ? AND path < ? ORDER BY path',
                )
                // "0" follows "/": every path under the folder, and no other.
                .all(`${clean}/`, `${clean}0`)
          ).map((row) => String(row['path'])),
        ),
      ),
    write: (path, content) =>
      changing(path, 'write', (db, clean, at) => {
        const body =
          typeof content === 'string' ? encoder.encode(content) : content
        db.prepare(
          'INSERT INTO documents (path, body, updated_at) VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at',
        ).run(clean, body, at)
        return true
      }),
    remove: (path) =>
      changing(
        path,
        'remove',
        (db, clean) =>
          Number(
            db.prepare('DELETE FROM documents WHERE path = ?').run(clean)
              .changes,
          ) > 0,
      ),
    transaction: (options, use) => {
      const paths = new Set<string>()
      const changes = { before: 0, after: 0 }
      return sqlite
        .writeScoped(
          () => paths,
          (db) => committed(options, use(db), paths, changes),
          options,
        )
        .pipe(Effect.tap(() => advanceMark(changes)))
    },
    transactionFiles: (options, use) =>
      Effect.gen(function* () {
        const paths = new Set<string>()
        const database = yield* env.path('database')
        const changes = { before: 0, after: 0 }
        if (yield* Effect.sync(() => existsSync(database)))
          return yield* sqlite
            .writeScoped(
              () => paths,
              (db) => committed(options, use(db), paths, changes),
              options,
            )
            .pipe(Effect.tap(() => advanceMark(changes)))
        return yield* sqlite.exclusiveScoped(
          () => paths,
          committed(options, use(null), paths),
        )
      }),
    state: Effect.flatMap(usersPath, (path) =>
      Effect.map(
        reading((db) => lastChange(db)),
        (changeId): StoreState => ({ users: fileIdentity(path), changeId }),
      ),
    ),
    stateFor: (scope) =>
      Effect.flatMap(usersPath, (path) =>
        Effect.map(
          reading((db) => {
            const changeId = lastChange(db)
            const touched = lastTouching(db, scope, changeId)
            return { changeId, ...(touched !== undefined && { touched }) }
          }),
          (found) => ({ users: fileIdentity(path), ...found }),
        ),
      ),
    push: pusher.push,
    status: pusher.status,
    alertStatus: pusher.alertStatus,
  })
})

/** The documents in users.sqlite, committed with the derived database. */
export const sqliteDataStore: Layer.Layer<
  DataStore,
  never,
  Environment | Sqlite
> = Layer.effect(DataStore, makeSqliteStore)

/** users.sqlite's path, while it exists: no file, no Conta yet. */
export const existingUsers = Effect.gen(function* () {
  const env = yield* Environment
  const path = yield* env.path('users').pipe(Effect.orElseSucceed(() => null))
  return path !== null && (yield* Effect.sync(() => existsSync(path)))
})

export const hasDataLocation = Effect.gen(function* () {
  return yield* (yield* DataStore).locate('').pipe(
    Effect.as(true),
    Effect.catchIf(
      (error) => error.code === 'missing_config',
      () => Effect.succeed(false),
    ),
  )
})
