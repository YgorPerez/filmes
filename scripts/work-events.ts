import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { envWithoutHookGit } from './git-env.ts'

const transitions = [
  'ready',
  'lane-requested',
  'lane-acquired',
  'start',
  'resume',
  'review',
  'finish',
] as const
const reasons = [
  'dependency',
  'quota',
  'machine-capacity',
  'review',
  'human-decision',
  'failure',
] as const
export type WorkEvent = { ticket: number; at: string } & (
  | { transition: (typeof transitions)[number]; reason?: never }
  | { transition: 'wait'; reason: (typeof reasons)[number] }
)
export type WorkExport = { version: 1; events: WorkEvent[] }

class InvalidEvent extends Error {}

function parse(
  id: string,
  state: string,
  reason: string,
  at: string,
): WorkEvent {
  const ticket = Number(id)
  if (
    !Number.isSafeInteger(ticket) ||
    ticket <= 0 ||
    String(ticket) !== id ||
    at.length !== 24 ||
    !Number.isFinite(Date.parse(at)) ||
    new Date(at).toISOString() !== at
  )
    throw new InvalidEvent()
  const transition = transitions.find((value) => value === state)
  if (transition && reason === '') return { ticket, at, transition }
  const code = reasons.find((value) => value === reason)
  if (state === 'wait' && code)
    return { ticket, at, transition: 'wait', reason: code }
  throw new InvalidEvent()
}

export function workEvents(folder: string) {
  const directory = execFileSync(
    'git',
    ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    {
      cwd: folder,
      env: envWithoutHookGit(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  ).trim()
  function withJournal<T>(run: (db: DatabaseSync) => T): T {
    const db = new DatabaseSync(join(directory, 'work-events-v1.sqlite'))
    try {
      db.exec('PRAGMA busy_timeout = 5000')
      // Bound the local journal to 8192 pages (32 MiB with SQLite defaults).
      db.exec('PRAGMA max_page_count = 8192')
      db.exec(
        'CREATE TABLE IF NOT EXISTS events (ticket INTEGER, at TEXT, transition TEXT, reason TEXT)',
      )
      db.exec(
        'CREATE UNIQUE INDEX IF NOT EXISTS replay ON events(ticket, at, transition, reason)',
      )
      return run(db)
    } finally {
      db.close()
    }
  }
  return {
    record(...args: string[]) {
      const [id, state, ...rest] = args
      const code = state === 'wait' ? rest.shift() : ''
      if (rest.length > 1) throw new InvalidEvent()
      const event = parse(
        id,
        state,
        code ?? '',
        rest[0] ?? new Date().toISOString(),
      )
      withJournal((db) =>
        db
          .prepare(
            'INSERT INTO events VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
          )
          .run(event.ticket, event.at, event.transition, event.reason ?? ''),
      )
    },
    export(): WorkExport {
      return withJournal((db) => {
        const rows = db
          .prepare(
            'SELECT ticket, at, transition, reason FROM events ORDER BY at, rowid',
          )
          .all()
        // Collapse retries only at read time. A late event may split a run.
        const last = new Map<number, WorkEvent>()
        const events: WorkEvent[] = []
        for (const row of rows) {
          const event = parse(
            String(row.ticket),
            String(row.transition),
            String(row.reason),
            String(row.at),
          )
          const previous = last.get(event.ticket)
          if (
            previous?.transition === event.transition &&
            previous.reason === event.reason
          )
            continue
          events.push(event)
          last.set(event.ticket, event)
        }
        return { version: 1, events }
      })
    },
  }
}

export function workFailure(error: unknown) {
  if (error instanceof InvalidEvent) return 'Invalid work event or command'
  if (
    error instanceof Error &&
    'errcode' in error &&
    typeof error.errcode === 'number'
  )
    return `Work event storage failed (${error.errcode})`
  if (
    error instanceof Error &&
    'status' in error &&
    typeof error.status === 'number'
  )
    return `Work event repository lookup failed (${error.status})`
  return 'Work event storage unavailable'
}

if (import.meta.main) {
  try {
    const [command, ...args] = process.argv.slice(2)
    const events = workEvents(process.cwd())
    if (command === 'record') events.record(...args)
    else if (command === 'export' && !args.length)
      console.log(JSON.stringify(events.export()))
    else throw new InvalidEvent()
  } catch (error) {
    console.error(workFailure(error))
    process.exitCode = 1
  }
}
