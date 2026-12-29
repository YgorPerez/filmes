import { Effect } from 'effect'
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
  { id, part, events, last, report }: ToldStart,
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
    if (closed) return true
    if (!waits && open >= most) return false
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
