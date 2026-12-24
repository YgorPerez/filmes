import { randomBytes } from 'node:crypto'
import { openAuthDatabase, serverEnv } from './server-env'

/** The key the app signs its links with: the Link da Sessão, the Link de
 * reivindicação and the Convite de amizade, each under a purpose of its
 * own. It lives in auth.sqlite, out of users.sqlite and its backups. */
export function signingKey(
  path = serverEnv().AUTH_DATABASE_PATH,
  issue: boolean,
): Uint8Array | null {
  using db = openAuthDatabase(path)
  const select = db.prepare('SELECT secret FROM session_link_key WHERE id = 1')
  const existing = select.get()
  if (existing?.secret instanceof Uint8Array) return existing.secret
  if (!issue) return null
  // Both images can serve the site during a deploy. Use the key that won.
  db.prepare('INSERT OR IGNORE INTO session_link_key VALUES (1, ?)').run(
    randomBytes(32),
  )
  const created = select.get()?.secret
  return created instanceof Uint8Array ? created : null
}
