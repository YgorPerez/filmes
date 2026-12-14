import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { DatabasePool, connectionCache } from '@filmes/engine/sqlite-pool'
import { observer } from '@filmes/engine/sqlite-observer'

// `auth.sqlite`: web sessions, Google login attempts, the MCP OAuth clients,
// codes and tokens (#120), and the Session link signing key (#180). Losing the
// database forces a new login and invalidates links already shared (ADR 0005).
// Append migrations here and never edit an applied one. Both images open the
// same file during a deploy, so changes must be additive.
const migrations: readonly string[] = [
  // `email` and not the Pessoa: the Dono gate runs again on every request
  // (`auth.ts`), so a Pessoa who stops being Dono is out at once.
  `CREATE TABLE web_sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL,
    expires_at INTEGER NOT NULL) STRICT;
  CREATE TABLE google_attempts (state_hash TEXT PRIMARY KEY,
    browser_hash TEXT NOT NULL, verifier TEXT NOT NULL, purpose TEXT NOT NULL,
    payload TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;`,
  // The MCP connector's OAuth (#120, `oauth-server.ts`). Clients come from
  // dynamic registration and are public (no secret). A grant is one
  // connection of one client for one email; its codes and tokens are stored
  // by their hash and go when the grant goes. `email`, as in `web_sessions`:
  // the Dono gate runs again on every token use.
  `CREATE TABLE oauth_clients (client_id TEXT PRIMARY KEY, name TEXT NOT NULL,
    redirect_uris TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
  CREATE TABLE oauth_codes (code_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES oauth_clients ON DELETE CASCADE,
    redirect_uri TEXT NOT NULL, code_challenge TEXT NOT NULL,
    scope TEXT NOT NULL, resource TEXT NOT NULL, email TEXT NOT NULL,
    expires_at INTEGER NOT NULL) STRICT;
  CREATE TABLE oauth_grants (grant_id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES oauth_clients ON DELETE CASCADE,
    email TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL,
    created_at INTEGER NOT NULL) STRICT;
  CREATE TABLE oauth_tokens (token_hash TEXT PRIMARY KEY,
    grant_id TEXT NOT NULL REFERENCES oauth_grants ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
    expires_at INTEGER NOT NULL) STRICT;
  CREATE INDEX oauth_tokens_grant ON oauth_tokens (grant_id);`,
  // Stable signing key shared by both images. A Session link expires
  // against the live Session file, independently of this database.
  `CREATE TABLE session_link_key (id INTEGER PRIMARY KEY CHECK (id = 1),
    secret BLOB NOT NULL CHECK (length(secret) = 32)) STRICT;`,
  // A grant row exists only with consent. Tokens are encrypted with the VPS
  // key, separately from the data repository and the derived database.
  `CREATE TABLE trakt_grants (person TEXT PRIMARY KEY, identity_hash TEXT NOT NULL,
    tokens BLOB NOT NULL, expires_at INTEGER NOT NULL, refresh_until INTEGER NOT NULL DEFAULT 0) STRICT;
  CREATE TABLE trakt_attempts (person TEXT PRIMARY KEY, state_hash TEXT NOT NULL,
    session_hash TEXT NOT NULL REFERENCES web_sessions(token_hash) ON DELETE CASCADE,
    verifier TEXT NOT NULL, expires_at INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0) STRICT;`,
  // The MCP connector's device flow (#433, RFC 8628). Both codes are stored
  // by their hash; `email` is set when a Dono approves on the page, and the
  // row goes when the client trades it or it expires.
  `CREATE TABLE oauth_device_codes (device_hash TEXT PRIMARY KEY,
    user_hash TEXT NOT NULL UNIQUE,
    client_id TEXT NOT NULL REFERENCES oauth_clients ON DELETE CASCADE,
    scope TEXT NOT NULL, resource TEXT NOT NULL, email TEXT,
    denied INTEGER NOT NULL DEFAULT 0, polled_at INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL) STRICT;`,
  // The account of a web session (#497): the gate is the account, which
  // Google's `sub` names, and no longer the e-mail. A session from before
  // has none and finds it by its e-mail.
  `ALTER TABLE web_sessions ADD COLUMN account TEXT;`,
  // The sign-ups of the last hour (#527), by the hash of the client's IP:
  // the login callback refuses a new account past `[sign_ups]
  // per_hour_per_ip` of `config/limits.toml`, and drops each row an hour
  // after it was written.
  `CREATE TABLE sign_ups (ip_hash TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
  CREATE INDEX sign_ups_ip ON sign_ups (ip_hash, at);`,
  // The MCP connector on accounts (#524): a grant keeps its account, and so
  // do the code and the device code that lead to one. `email` stays, NOT
  // NULL, for the image of before during a deploy. A grant from before has
  // none: its e-mail finds the account once, and the grant keeps it.
  `ALTER TABLE oauth_codes ADD COLUMN account TEXT;
  ALTER TABLE oauth_grants ADD COLUMN account TEXT;
  ALTER TABLE oauth_device_codes ADD COLUMN account TEXT;`,
]

export const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('base64url')

function migrateAuth(path: string, changes: readonly string[] = migrations) {
  const db = new DatabaseSync(path)
  try {
    observer?.opened('auth', db)
    db.exec(
      // `secure_delete`: a deleted row's bytes are zeroed, not left in a
      // free page (#606).
      'PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY;',
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(
        'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, checksum TEXT NOT NULL) STRICT',
      )
      for (const [index, sql] of changes.entries()) {
        const version = index + 1
        const checksum = tokenHash(sql)
        const applied = db
          .prepare('SELECT checksum FROM schema_migrations WHERE version = ?')
          .get(version)
        if (applied && applied.checksum !== checksum)
          throw new Error(`Migration ${version} changed after being applied.`)
        if (!applied) {
          db.exec(sql)
          db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(
            version,
            checksum,
          )
        }
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

const pool = new DatabasePool()
process.once('exit', () => pool.close())

type Session = { email: string; account: string | null; expires: number }
const sessions = connectionCache<Session>()

function session(db: DatabaseSync, hash: string, now: number) {
  const { cache, version } = sessions(db)
  const hit = cache.get(hash, version)
  if (hit) return hit.expires > now ? hit : null
  const row = db
    .prepare(
      'SELECT email, account, expires_at FROM web_sessions WHERE token_hash = ? AND expires_at > ?',
    )
    .get(hash, now)
  if (typeof row?.email !== 'string') return null
  const value = {
    email: row.email,
    account: typeof row.account === 'string' ? row.account : null,
    expires: Number(row.expires_at),
  }
  cache.set(hash, version, value)
  return value
}

/** The caller closes the lease. Migration probes and in-memory databases
 * have independent lifetimes. */
export function openAuthDatabase(path: string, changes?: readonly string[]) {
  const db =
    changes || path === ':memory:'
      ? migrateAuth(path, changes)
      : pool.take(path, migrateAuth)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    pool.release(db)
  }
  return {
    prepare: db.prepare.bind(db),
    exec: db.exec.bind(db),
    get isTransaction() {
      return db.isTransaction
    },
    session: (hash: string, now: number) => session(db, hash, now),
    close,
    [Symbol.dispose]: close,
  }
}

export type AuthDatabase = ReturnType<typeof openAuthDatabase>
