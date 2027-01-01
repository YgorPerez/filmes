import { DateTime, Effect } from 'effect'
import { Environment } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { withSpeeds } from './speed.ts'

// The last playback starts of real people (#4329, spec #4323), which "95 of the last 100 in each mode" is read from. It
// needs an order, so unlike a page's speed each start has a row (ADR 0010, "Playback starts"): what came of it, and
// nothing of whose it was, which title, which device or at what time. What a start is and how it is judged is the
// player's contract (`packages/finder/playback-start.ts`), which the site hands in as `judge`.

/** What a player told of a start so far. Each report has all the ones before
 * it had, so the one with the most `events`, and then the one that goes on
 * until the `last` moment, stands for them all. */
export interface ToldStart {
  readonly id: string
  /** `whole`, or the half of a start two devices tell. */
  readonly part: 'whole' | 'sender' | 'receiver'
  readonly events: number
  readonly last: number
  readonly report: string
  readonly timeline?: {
    day: string | undefined
    mode: string
    sample: string
    control: boolean
    ordinal: number
    entries: string
  }
}

/** What is kept of a start. */
export interface ClosedStart {
  readonly mode: string
  readonly sample: string
  readonly verdict: string
  readonly reason: string | null
  readonly startMs: number | null
  readonly startByMs: number | null
  readonly cancelled: boolean
  readonly retries: number
  readonly stages: Readonly<Record<string, number>>
}

export interface KeptStart extends ClosedStart {
  readonly day: string
}

/** Keeps what was told of a start until `quietAt`, or until more is told. One
 * already closed stays as it was. False when `most` others wait already, and
 * this one did not: nothing is kept of it. */
export const keepPlaybackStart = Effect.fnUntraced(function* (
  { id, part, events, last, report, timeline }: ToldStart,
  quietAt: number,
  most: number,
) {
  const { today } = yield* Run
  return yield* withSpeeds(today, (db) => {
    const { closed, waits, open } = db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM closed_starts WHERE id = ?1) AS closed,
           EXISTS (SELECT 1 FROM open_starts WHERE id = ?1) AS waits,
           (SELECT count(DISTINCT id) FROM open_starts) AS open`,
      )
      .get(id) as { closed: number; waits: number; open: number }
    if (!closed && !waits && open >= most) return false
    if (timeline) {
      const { day = today, mode, sample, control, ordinal, entries } = timeline
      // Offline delivery never resets the clock. A control on either Cast
      // device labels the entire play, even when reports arrive out of order.
      db.prepare(`INSERT INTO playback_timelines
        SELECT ?, ?, ?, ?, ?, min(?, ?), ?, ? WHERE ? > date(?, '-7 days')
        ON CONFLICT(id,part) DO UPDATE SET
          sample=excluded.sample, day=min(day,excluded.day), ordinal=excluded.ordinal, entries=excluded.entries
        WHERE excluded.ordinal > ordinal AND mode=excluded.mode AND
          (sample=excluded.sample OR (sample IN ('real','own-copy') AND excluded.sample IN ('real','own-copy')))`).run(
        id,
        part,
        mode,
        sample,
        Number(control),
        day,
        today,
        ordinal,
        entries,
        day,
        today,
      )
      db.prepare(`UPDATE playback_timelines SET control=1 WHERE id=? AND
        (? OR EXISTS (SELECT 1 FROM playback_timelines WHERE id=? AND control=1))`).run(
        id,
        Number(control),
        id,
      )
    }
    if (closed) return true
    db.prepare(
      `INSERT INTO open_starts (id, part, events, last, quiet_at, report)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET events = excluded.events, last = excluded.last,
         quiet_at = excluded.quiet_at, report = excluded.report
       WHERE (excluded.events, excluded.last) >= (events, last)`,
    ).run(id, part, events, last, quietAt, report)
    return true
  })
})

/** How much of what was told one `closePlaybackStarts` reads, in characters. */
const MOST_READ = 512 * 1024

/** Turns into a row each of the first starts nobody told more of by `now`, with
 * what `judge` makes of its reports, and says how many they were: `most`, or
 * fewer that told a lot. All of it holds the process, so the caller asks again
 * for the rest. Each time waits for the disk once, so it is not one by one. */
export const closePlaybackStarts = Effect.fnUntraced(function* (
  judge: (reports: readonly string[]) => ClosedStart,
  now: number,
  most = 100,
) {
  const { today } = yield* Run
  return yield* withSpeeds(today, (db) => {
    const quiet = db
      .prepare(
        `SELECT id FROM open_starts
         GROUP BY id HAVING max(quiet_at) <= ? ORDER BY max(quiet_at) LIMIT ?`,
      )
      .all(now, most) as { id: string }[]
    const told = db.prepare('SELECT report FROM open_starts WHERE id = ?')
    const add = db.prepare(
      `INSERT INTO playback_starts
         (day, mode, sample, verdict, reason, start_ms, start_by_ms, cancelled, retries, stages)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const close = db.prepare('INSERT INTO closed_starts VALUES (?, ?)')
    const forget = db.prepare('DELETE FROM open_starts WHERE id = ?')
    let done = 0
    let read = 0
    for (const { id } of quiet) {
      if (read >= MOST_READ) break
      const reports = told.all(id).map(({ report }) => String(report))
      for (const { length } of reports) read += length
      const row = judge(reports)
      add.run(
        today,
        row.mode,
        row.sample,
        row.verdict,
        row.reason,
        row.startMs,
        row.startByMs,
        Number(row.cancelled),
        row.retries,
        JSON.stringify(row.stages),
      )
      close.run(id, today)
      forget.run(id)
      done++
    }
    return done
  })
})

/** The starts of the last 30 days, the oldest first. */
export const playbackStarts = Effect.gen(function* () {
  const { today } = yield* Run
  return yield* withSpeeds(today, (db) =>
    db
      .prepare('SELECT * FROM playback_starts ORDER BY place')
      .all()
      .map((row): KeptStart => ({
        day: String(row['day']),
        mode: String(row['mode']),
        sample: String(row['sample']),
        verdict: String(row['verdict']),
        reason: row['reason'] as string | null,
        startMs: row['start_ms'] as number | null,
        startByMs: row['start_by_ms'] as number | null,
        cancelled: row['cancelled'] === 1,
        retries: Number(row['retries']),
        stages: JSON.parse(String(row['stages'])) as Record<string, number>,
      })),
  )
})

type Observation = {
  type: string
  at: number
  order: number
  moving?: boolean
  state?: string
}

function missingObservations(
  entries: readonly Observation[],
  part: string,
  alone: boolean,
) {
  const types = new Set(entries.map((event) => event.type))
  const missing: string[] = []
  if (alone && part !== 'whole')
    missing.push(part === 'sender' ? 'receiver' : 'sender')
  if (!types.has('started')) missing.push('intent')
  if (part !== 'sender') {
    for (const type of ['firstByte', 'decoderReady'])
      if (!types.has(type)) missing.push(type)
    if (!entries.some((event) => event.type === 'picture' && event.moving))
      missing.push('motion')
    if (
      !entries.some(
        (event) => event.type === 'sound' && event.state !== 'unknown',
      )
    )
      missing.push('sound')
    if (!types.has('effective')) missing.push('effective')
    if (!['left', 'ended', 'failed'].some((type) => types.has(type)))
      missing.push('termination')
  }
  return missing
}

// Internal investigation only. A code is never an authentication credential.
// Sender and receiver use independent monotonic clocks. Never sort across them.
export const playbackTimelineByCode = Effect.fnUntraced(function* (
  id: string,
  controls = false,
) {
  const { today } = yield* Run
  // The shared sweep uses local days. Timeline snapshots change day at UTC
  // midnight, up to three hours before the local sweep reaches that date.
  const { fixedToday } = yield* Environment
  const utc = fixedToday ?? DateTime.formatIsoDate(yield* DateTime.now)
  return yield* withSpeeds(today, (db) =>
    db
      .prepare(`SELECT part,mode,sample,entries FROM playback_timelines
    WHERE id=? AND control=? AND ordinal>0
      AND day > date(?, '-7 days') AND day <= ? ORDER BY part DESC`)
      .all(id, Number(controls), utc, utc)
      .map((row, _, parts) => {
        const entries = JSON.parse(
          String(row['entries']),
        ) as readonly Observation[]
        const part = String(row['part'])
        return {
          part,
          mode: String(row['mode']),
          sample: String(row['sample']),
          entries,
          missing: missingObservations(entries, part, parts.length === 1),
        }
      }),
  )
})
