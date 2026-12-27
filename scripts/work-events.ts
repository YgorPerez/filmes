import { processFailure } from './process-failure.ts'
import { spawnSync } from 'node:child_process'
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

export function parseWorkEvent(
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

// Replay all clones together. Stable sorting preserves local order for ties.
export function replayWorkEvents(
  histories: readonly WorkExport[],
): WorkEvent[] {
  const ordered = histories
    .flatMap((history) => history.events)
    .sort((a, b) => a.at.localeCompare(b.at))
  const seen = new Set<string>()
  const unique = ordered.filter((event) => {
    const key = JSON.stringify([
      event.ticket,
      event.at,
      event.transition,
      event.reason,
    ])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  // A retry tied with another state is evidence of ambiguity, even when
  // the same transition was already seen earlier.
  const last = new Map<number, WorkEvent>()
  const tied = new Set<WorkEvent>()
  for (const event of unique) {
    const previous = last.get(event.ticket)
    if (previous?.at === event.at) {
      tied.add(previous)
      tied.add(event)
    }
    last.set(event.ticket, event)
  }
  last.clear()
  return unique.filter((event) => {
    const previous = last.get(event.ticket)
    if (
      !tied.has(event) &&
      previous?.transition === event.transition &&
      !tied.has(previous) &&
      previous.reason === event.reason
    )
      return false
    last.set(event.ticket, event)
    return true
  })
}

class LookupFailure extends Error {}

export function workEvents(folder: string) {
  const result = spawnSync(
    'git',
    ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    {
      cwd: folder,
      env: envWithoutHookGit(),
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  )
  if (result.error || result.status !== 0)
    throw new LookupFailure(String(processFailure(result)))
  const directory = result.stdout.trim()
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
      const event = parseWorkEvent(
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
        // Another clone may have recorded a transition between equal states.
        const events = rows.map((row) =>
          parseWorkEvent(
            String(row.ticket),
            String(row.transition),
            String(row.reason),
            String(row.at),
          ),
        )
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
  if (error instanceof LookupFailure)
    return `Work event repository lookup failed (${error.message})`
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
