import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import type { DatabaseSync, StatementSync } from 'node:sqlite'

function identity(path: string) {
  const file = statSync(path, { bigint: true, throwIfNoEntry: false })
  return file && `${file.dev}:${file.ino}:${file.birthtimeNs}`
}

interface Entry {
  path: string
  file: string
  db: DatabaseSync
}

/** A lease is exclusive, even across a fiber yield in a write transaction.
 * Keep only idle handles here so another request never sees uncommitted rows. */
export class DatabasePool {
  private readonly idle = new Set<Entry>()
  private readonly active = new Map<DatabaseSync, Entry>()

  take(path: string, open: (path: string) => DatabaseSync) {
    const key = resolve(path)
    const file = identity(key)
    for (const entry of this.idle) {
      if (entry.path !== key) continue
      this.idle.delete(entry)
      if (entry.file === file && entry.db.isOpen) {
        this.active.set(entry.db, entry)
        return entry.db
      }
      if (entry.db.isOpen) entry.db.close()
    }
    const db = open(key)
    try {
      const opened = identity(key)
      if (!opened) throw new Error('Database disappeared during open')
      const prepare = db.prepare.bind(db)
      const statements = new Map<string, StatementSync>()
      db.prepare = (sql, options) => {
        if (options) return prepare(sql, options)
        const hit = statements.get(sql)
        if (hit) return hit
        const statement = prepare(sql)
        if (statements.size >= 128) statements.clear()
        statements.set(sql, statement)
        return statement
      }
      this.active.set(db, { path: key, file: opened, db })
      return db
    } catch (error) {
      db.close()
      throw error
    }
  }

  release(db: DatabaseSync) {
    const entry = this.active.get(db)
    this.active.delete(db)
    if (!db.isOpen) return
    if (!entry) return db.close()
    try {
      if (db.isTransaction) db.exec('ROLLBACK')
    } catch (error) {
      db.close()
      throw error
    }
    if (this.idle.size >= 8) {
      const oldest = this.idle.values().next().value
      if (oldest) {
        this.idle.delete(oldest)
        oldest.db.close()
      }
    }
    this.idle.add(entry)
  }

  close() {
    for (const { db } of this.idle) db.close()
    this.idle.clear()
    for (const db of this.active.keys()) if (db.isOpen) db.close()
    this.active.clear()
  }
}

/** total_changes covers this handle, data_version every other writer
 * (including the other image during a deploy). */
function revision(db: DatabaseSync) {
  const row = db
    .prepare(
      'SELECT total_changes() AS writes, data_version FROM pragma_data_version',
    )
    .get()
  return `${Number(row?.['writes'])}:${Number(row?.['data_version'])}`
}

export function connectionCache<A>() {
  const caches = new WeakMap<DatabaseSync, LoginCache<A>>()
  return (db: DatabaseSync) => {
    let cache = caches.get(db)
    if (!cache) {
      cache = new LoginCache<A>()
      caches.set(db, cache)
    }
    return { cache, version: revision(db) }
  }
}

class LoginCache<A> {
  private readonly entries = new Map<
    string,
    { value: A; until: number; version: string }
  >()

  get(key: string, version: string) {
    const hit = this.entries.get(key)
    if (!hit) return
    this.entries.delete(key)
    if (hit.version !== version || hit.until <= performance.now()) return
    this.entries.set(key, hit)
    return hit.value
  }

  set(key: string, version: string, value: A) {
    this.entries.delete(key)
    if (this.entries.size >= 512) {
      const oldest = this.entries.keys().next().value
      if (oldest !== undefined) this.entries.delete(oldest)
    }
    this.entries.set(key, { value, version, until: performance.now() + 30_000 })
  }
}
