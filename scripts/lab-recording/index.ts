import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const fiveDays = 5 * 24 * 60 * 60 * 1000
const capacity = 20_000_000_000
type Result = 'passed' | 'source' | 'playback' | 'incomplete' | 'interrupted'
type Removal = 'success' | 'resolved' | 'expired' | 'capacity'

export interface Summary {
  runId: string
  ticket: number
  started: number
  bytes: number
  result: Result | 'recording'
  removal: Removal | null
}

function databasePath(parent: string) {
  const folder = join(realpathSync(parent), 'finder-lab-recordings')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (!lstatSync(folder).isDirectory())
    throw new Error('Unsafe recording directory')
  const file = join(folder, 'evidence.sqlite')
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const stat = lstatSync(file + suffix, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.nlink !== 1))
      throw new Error('Unsafe recording file')
  }
  return file
}

function initialize(db: DatabaseSync) {
  db.exec(`
    PRAGMA auto_vacuum = FULL;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY, session TEXT, runId TEXT UNIQUE, ticket INTEGER, started INTEGER, owner INTEGER,
      bytes INTEGER DEFAULT 0, result TEXT DEFAULT 'recording', removal TEXT
    );
    CREATE TABLE IF NOT EXISTS chunks (id INTEGER PRIMARY KEY, runId TEXT, media BLOB);
    CREATE INDEX IF NOT EXISTS by_run ON chunks(runId);
  `)
}

function remove(db: DatabaseSync, runId: string, reason: Removal) {
  db.prepare('DELETE FROM chunks WHERE runId = ?').run(runId)
  db.prepare(
    'UPDATE runs SET removal = ? WHERE runId = ? AND removal IS NULL',
  ).run(reason, runId)
}

function sweep(db: DatabaseSync, now: number, resolved: ReadonlySet<number>) {
  const rows = db
    .prepare(`SELECT runId, ticket, started, owner, result FROM runs
    WHERE removal IS NULL OR result = 'recording'`)
    .all()
  for (const { runId, ticket, started, owner, result } of rows) {
    if (result === 'recording' && owner !== process.pid) {
      try {
        // Signal zero only checks whether another lane's writer still exists.
        process.kill(Number(owner), 0)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
        db.prepare(
          "UPDATE runs SET result = 'interrupted' WHERE runId = ?",
        ).run(runId)
      }
    }
    if (resolved.has(Number(ticket))) remove(db, String(runId), 'resolved')
    else if (now - Number(started) >= fiveDays)
      remove(db, String(runId), 'expired')
  }
}

function reserve(db: DatabaseSync, runId: string, size: number, limit: number) {
  const rows = db
    .prepare(`SELECT runId, bytes FROM runs WHERE removal IS NULL
    ORDER BY started, rowid`)
    .all()
  let total = rows.reduce((sum, row) => sum + Number(row.bytes), size)
  for (const row of rows) {
    if (total <= limit) break
    remove(db, String(row.runId), 'capacity')
    if (row.runId === runId) break
    total -= Number(row.bytes)
  }
}

function checkTicket(ticket: number) {
  if (!Number.isSafeInteger(ticket) || ticket <= 0)
    throw new Error('Invalid ticket')
}

// The parent is a trusted host directory shared by lanes. Only the isolated
// test player supplies bytes. No input path, device, URL or diagnostic text.
export function labRecordings(
  parent = homedir(),
  now = Date.now,
  limit = capacity,
) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > capacity)
    throw new Error('Invalid recording limit')
  const session = randomUUID()
  const db = new DatabaseSync(databasePath(parent), { timeout: 5000 })
  function transaction<T>(work: () => T) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = work()
      db.exec('COMMIT')
      return value
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }

  function maintain(resolved: readonly number[] = []) {
    resolved.forEach(checkTicket)
    transaction(() => sweep(db, now(), new Set(resolved)))
  }

  try {
    initialize(db)
    maintain()
  } catch (error) {
    db.close()
    throw error
  }

  function start(ticket: number) {
    checkTicket(ticket)
    const runId = randomUUID()
    transaction(() => {
      const started = now()
      sweep(db, started, new Set())
      db.prepare(
        'INSERT INTO runs(runId, ticket, started, owner, session) VALUES (?, ?, ?, ?, ?)',
      ).run(runId, ticket, started, process.pid, session)
    })
    function append(media: Uint8Array) {
      if (!(media instanceof Uint8Array)) throw new Error('Invalid test media')
      transaction(() => {
        const row = db
          .prepare('SELECT result, removal FROM runs WHERE runId = ?')
          .get(runId)
        if (row?.result !== 'recording') throw new Error('Finished recording')
        if (row.removal || !media.byteLength) return
        reserve(db, runId, media.byteLength, limit)
        const updated = db
          .prepare(
            'UPDATE runs SET bytes = bytes + ? WHERE runId = ? AND removal IS NULL',
          )
          .run(media.byteLength, runId)
        if (updated.changes)
          db.prepare('INSERT INTO chunks(runId, media) VALUES (?, ?)').run(
            runId,
            media,
          )
      })
    }
    function finish(result: Result) {
      if (
        !['passed', 'source', 'playback', 'incomplete', 'interrupted'].includes(
          result,
        )
      )
        throw new Error('Invalid recording result')
      transaction(() => {
        const updated = db
          .prepare(
            "UPDATE runs SET result = ? WHERE runId = ? AND result = 'recording'",
          )
          .run(result, runId)
        if (!updated.changes) throw new Error('Finished recording')
        if (result === 'passed') remove(db, runId, 'success')
        sweep(db, now(), new Set())
      })
    }
    return { runId, append, finish }
  }

  // Arm the recorder before the player can consume its first test block.
  async function capture(
    ticket: number,
    testMedia: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
    play: (media: AsyncIterable<Uint8Array>) => Promise<Result>,
  ) {
    const run = start(ticket)
    async function* recorded() {
      for await (const block of testMedia) {
        run.append(block)
        yield block
      }
    }
    let result: Result
    try {
      result = await play(recorded())
    } catch (error) {
      run.finish('interrupted')
      throw error
    }
    run.finish(result)
    return run.runId
  }

  function summaries() {
    maintain()
    return db
      .prepare(
        'SELECT runId, ticket, started, bytes, result, removal FROM runs ORDER BY started, rowid',
      )
      .all() as unknown as Summary[]
  }

  function* replay(runId: string) {
    maintain()
    const chunks = db.prepare(
      'SELECT media FROM chunks WHERE runId = ? ORDER BY rowid',
    )
    for (const row of chunks.iterate(runId)) yield row.media as Uint8Array
  }

  function close() {
    try {
      db.prepare(
        "UPDATE runs SET result = 'interrupted' WHERE session = ? AND result = 'recording'",
      ).run(session)
    } finally {
      db.close()
    }
  }
  return { capture, start, maintain, summaries, replay, close }
}
