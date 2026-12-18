// The site opened from the phone, signed in (#2173, map #2146). Rare admin (Importar, the Casa's settings, Baixar meus
// dados) stays on the site: the phone asks `/api/pessoal/site` with its `finder` token for a link that signs the
// browser into the same Conta and lands on a page of this site. The link carries a random key of 256 bits, in the
// query, which the Nginx log leaves out; `auth.sqlite` keeps only its hash, the Conta and the page, for two minutes,
// and the first open deletes the row. Server only.

import { createHash, randomBytes } from 'node:crypto'
import type { StatementSync } from 'node:sqlite'

type Database = { prepare: (sql: string) => StatementSync }

/** How long a link waits for the browser. */
const SITE_LINK_MS = 2 * 60_000
const MAX_PATH = 512
const KEY = /^[\w-]{43}$/
/** Paths a link never lands on: the login's and the APIs' own. */
const CLOSED = /^\/(?:auth|oauth|api)(?:[/?#]|$)|^\/mcp(?:[/?#]|$)/

const keyHash = (key: string) =>
  createHash('sha256').update(key).digest('base64url')

/** `value` when it is a path of this site (with its query and fragment), else null: never another origin, a
 * scheme, a `//host`, a backslash, a space or a control character, nor the login's and the APIs' paths. */
export function sitePath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_PATH) return null
  if (!value.startsWith('/') || value.startsWith('//')) return null
  // Backslash and whitespace here; the URL parser escapes any other control character, so the round trip refuses it.
  if (/[\\\s]/.test(value)) return null
  const base = 'http://site.invalid'
  const url = new URL(value, base)
  if (url.origin !== base) return null
  const path = url.pathname + url.search + url.hash
  return path === value && !CLOSED.test(path) ? path : null
}

/** A new link's key for `holder` to `path` (checked by `sitePath`); the stale rows go first. */
export function issueSiteLink(
  db: Database,
  holder: { account: string; email: string },
  path: string,
  now: number,
) {
  const key = randomBytes(32).toString('base64url')
  db.prepare('DELETE FROM site_links WHERE expires_at <= ?').run(now)
  db.prepare('INSERT INTO site_links VALUES (?, ?, ?, ?, ?)').run(
    keyHash(key),
    holder.account,
    holder.email,
    path,
    now + SITE_LINK_MS,
  )
  return key
}

/** The Conta and page of a live key, spent by this read; null for any other key. */
export function takeSiteLink(db: Database, key: unknown, now: number) {
  if (typeof key !== 'string' || !KEY.test(key)) return null
  const row = db
    .prepare(
      'DELETE FROM site_links WHERE token_hash = ? RETURNING account, email, path, expires_at',
    )
    .get(keyHash(key))
  if (!row || Number(row.expires_at) <= now) return null
  return {
    account: String(row.account),
    email: String(row.email),
    path: String(row.path),
  }
}
