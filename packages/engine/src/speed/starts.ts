import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { Run } from '../runtime/Run.ts'
import { countCohort, recountAsControl } from './cohorts.ts'
import { castDigest } from './starts-schema.ts'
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
  /** For the protected totals alone (`cohorts.ts`): no row has them. */
  readonly version?: number | null
  readonly route?: string | null
  readonly opening?: string | null
}

export interface KeptStart extends ClosedStart {
  readonly day: string
}

function prepareForExpiry(
  db: DatabaseSync,
  id: string,
  occurrence: string,
  judge: (reports: readonly string[]) => ClosedStart,
) {
  // Both halves must expire together from the pending judgment. Their
  // diagnostic timelines still expire independently by occurrence.
  const parts = db
    .prepare(
      'SELECT report, min(day) OVER () AS day FROM open_starts WHERE id=?',
    )
    .all(id)
  const first = parts[0]?.['day']
  const day =
    typeof first === 'string' && first < occurrence ? first : occurrence
  const provisional = judge(parts.map((p) => String(p['report'])))
  db.prepare('UPDATE open_starts SET day=?, provisional=? WHERE id=?').run(
    day,
    JSON.stringify(provisional),
    id,
  )
}

/** A Cast already counted turns out to be a test: it moves to the controls. Only
 * once, since where it was counted is forgotten with it, and only while its
 * detail lives. */
function becameControl(db: DatabaseSync, digest: string, said = 'real') {
  const link = db
    .prepare(
      'DELETE FROM cast_links WHERE digest=? RETURNING place, version, route, opening',
    )
    .get(digest) as
    | {
        place: number
        version: string | null
        route: string | null
        opening: string | null
      }
    | undefined
  if (!link) return
  const { place, version, route, opening } = link
  const row = db
    .prepare(
      'SELECT day, mode, sample, verdict FROM playback_starts WHERE place=?',
    )
    .get(place) as
    | { day: string; mode: string; sample: string; verdict: string }
    | undefined
  if (!row || !isUncontrolled(row.sample)) return
  const label = isUncontrolled(said) ? 'controlled' : said
  // As when both halves are judged together.
  const sample =
    label === 'controlled' && opening === 'resume' ? 'resumed' : label
  db.prepare('UPDATE playback_starts SET sample=? WHERE place=?').run(
    sample,
    place,
  )
  recountAsControl(db, row.day, { ...row, version, route, opening })
}
const isUncontrolled = (sample: string) =>
  sample === 'real' || sample === 'own-copy'

/** Keeps what was told of a start until `quietAt`, or until more is told. One
 * already closed stays as it was. False when `most` others wait already, and
 * this one did not: nothing is kept of it. */
export const keepPlaybackStart = Effect.fnUntraced(function* (
  { id, part, events, last, report, timeline }: ToldStart,
  quietAt: number,
  most: number,
  judge: (reports: readonly string[]) => ClosedStart,
) {
  const { today: local } = yield* Run
  return yield* withSpeeds(local, (db, today) => {
    // Without an occurrence day the first receipt is the only available
    // upper bound. An earlier day already kept wins over it.
    const occurrence = timeline?.day ?? today
    if (
      occurrence > today ||
      Date.parse(today) - Date.parse(occurrence) >= 7 * 86400000
    )
      return 'expired' as const
    const digest = part === 'whole' ? null : castDigest(id)
    // Once the short legacy tombstone is gone, a retained snapshot with
    // no pending judgment still proves the play has already been counted.
    const { closed, waits, open, known } = db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM closed_starts WHERE id = ?1) AS closed,
           EXISTS (SELECT 1 FROM open_starts WHERE id = ?1) AS waits,
           (EXISTS (SELECT 1 FROM playback_timelines WHERE id = ?1) OR EXISTS (SELECT 1 FROM cast_markers WHERE digest = ?2)) AS known,
           (SELECT count(DISTINCT id) FROM open_starts) AS open`,
      )
      .get(id, digest) as {
      closed: number
      known: number
      waits: number
      open: number
    }
    if (!closed && !known && !waits && open >= most) return false
    // Even legacy Cast halves without detail need a marker.
    // A late control must label both parts even after judgment.
    const marker =
      digest === null
        ? undefined
        : db
            .prepare(`INSERT INTO cast_markers (digest,day,control)
      VALUES (?, ?, ?)
      ON CONFLICT(digest) DO UPDATE SET
        day=min(day,excluded.day), control=max(control,excluded.control)
      RETURNING control`)
            .get(digest, occurrence, Number(timeline?.control ?? false))
    if (timeline) {
      const { mode, sample, control, ordinal, entries } = timeline
      const controlled = Number(control || marker?.['control'] === 1)
      // Offline delivery never resets the clock. A control on either Cast
      // device labels the entire play, even when reports arrive out of order.
      db.prepare(`INSERT INTO playback_timelines
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id,part) DO UPDATE SET
          sample=excluded.sample, day=min(day,excluded.day), ordinal=excluded.ordinal, entries=excluded.entries
        WHERE excluded.ordinal > ordinal AND mode=excluded.mode AND
          (sample=excluded.sample OR (sample IN ('real','own-copy') AND excluded.sample IN ('real','own-copy')))`).run(
        id,
        part,
        mode,
        sample,
        controlled,
        occurrence,
        ordinal,
        entries,
      )
      db.prepare(`UPDATE playback_timelines SET control=1 WHERE id=? AND
        (? OR EXISTS (SELECT 1 FROM playback_timelines WHERE id=? AND control=1))`).run(
        id,
        controlled,
        id,
      )
    }
    // The sender of a Cast stops as the TV takes over: its silence says nothing.
    if (timeline && timeline.ordinal > 0 && part !== 'sender')
      db.prepare(
        `INSERT INTO live_plays VALUES (?, ?, ?)
         ON CONFLICT DO UPDATE SET quiet_at=max(quiet_at,excluded.quiet_at)`,
      ).run(id, occurrence, quietAt)
    if (closed || (known && !waits)) {
      if (digest !== null && marker?.['control'] === 1)
        becameControl(db, digest, timeline?.sample)
      return true
    }
    db.prepare(
      `INSERT INTO open_starts (id, part, events, last, quiet_at, report, day)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET events = excluded.events, last = excluded.last,
         quiet_at = excluded.quiet_at, report = excluded.report
       WHERE (excluded.events, excluded.last) > (events, last) OR ((excluded.events, excluded.last) = (events, last) AND excluded.report <> report)`,
    ).run(id, part, events, last, quietAt, report, occurrence)
    prepareForExpiry(db, id, occurrence, judge)
    return true
  })
})

/** What ends a timeline: nothing comes after it. */
const ENDINGS = ['left', 'ended', 'failed']

/** Marks the play `id` as cut off: its app closed with no end to tell, nobody
 * knows when (#6308). Nothing happens to one that ended, nor is anything kept of
 * one that is not here. Its verdict stays as its reports made it. */
export const keepCutPlay = Effect.fnUntraced(function* (id: string) {
  const { today } = yield* Run
  yield* withSpeeds(today, (db) =>
    db
      .prepare(
        `INSERT OR REPLACE INTO cut_plays
         SELECT id, day, ordinal FROM playback_timelines
         WHERE id=? AND part='whole' AND ordinal>0
           AND entries ->> '$[#-1].type' NOT IN (SELECT value FROM json_each(?))`,
      )
      .run(id, JSON.stringify(ENDINGS)),
  )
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
  const { today: local } = yield* Run
  return yield* withSpeeds(local, (db, today) => {
    db.prepare('DELETE FROM live_plays WHERE quiet_at <= ?').run(now)
    const quiet = db
      .prepare(
        `SELECT id, min(day) AS day FROM open_starts
         GROUP BY id HAVING max(quiet_at) <= ? ORDER BY max(quiet_at) LIMIT ?`,
      )
      .all(now, most) as { id: string; day: string | null }[]
    const told = db.prepare('SELECT report FROM open_starts WHERE id = ?')
    const add = db.prepare(
      `INSERT INTO playback_starts
         (day, mode, sample, verdict, reason, start_ms, start_by_ms, cancelled, retries, stages)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const close = db.prepare('INSERT INTO closed_starts VALUES (?, ?)')
    // No row but a Cast's has a marker.
    const link = db.prepare(
      `INSERT OR REPLACE INTO cast_links
       SELECT digest, ?, ?, ?, ?, ? FROM cast_markers WHERE digest=?`,
    )
    const forget = db.prepare('DELETE FROM open_starts WHERE id = ?')
    let done = 0
    let read = 0
    for (const { id, day } of quiet) {
      if (read >= MOST_READ) break
      const reports = told.all(id).map(({ report }) => String(report))
      for (const { length } of reports) read += length
      const row = judge(reports)
      const { lastInsertRowid } = add.run(
        day ?? today,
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
      countCohort(db, day ?? today, row)
      link.run(
        day ?? today,
        lastInsertRowid,
        row.version?.toString() ?? null,
        row.route ?? null,
        row.opening ?? null,
        castDigest(id),
      )
      close.run(id, day ?? today)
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

function missingIntervals(entries: readonly Observation[]) {
  const gaps: Array<{ from: number; to: number }> = []
  let from = 1
  for (const { type, order } of entries) {
    if (type === 'gap') continue
    if (order > from) gaps.push({ from, to: order - 1 })
    from = order + 1
  }
  const last = entries.at(-1)?.order ?? 0
  if (last >= from) gaps.push({ from, to: last })
  return gaps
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
    if (!ENDINGS.some((type) => types.has(type))) missing.push('termination')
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
  // The read has its own UTC cutoff, whatever the sweep has deleted.
  return yield* withSpeeds(today, (db, utc) =>
    db
      .prepare(`SELECT part,mode,sample,entries,
      EXISTS (SELECT 1 FROM cut_plays AS cut
        WHERE cut.id=playback_timelines.id AND part='whole' AND cut.ordinal=playback_timelines.ordinal) AS cut,
      EXISTS (SELECT 1 FROM live_plays WHERE live_plays.id=playback_timelines.id) AS live
    FROM playback_timelines
    WHERE id=? AND control=? AND ordinal>0
      AND day > date(?, '-7 days') AND day <= ? ORDER BY part DESC`)
      .all(id, Number(controls), utc, utc)
      .map((row, _, parts) => {
        const entries = JSON.parse(
          String(row['entries']),
        ) as readonly Observation[]
        const part = String(row['part'])
        const missing = missingObservations(entries, part, parts.length === 1)
        const cutOff = row['cut'] === 1
        return {
          part,
          mode: String(row['mode']),
          sample: String(row['sample']),
          entries,
          gaps: missingIntervals(entries),
          missing,
          // Without it a play with no end may still be open.
          cutOff,
          // Its player is expected to report each minute, also paused. That it
          // stopped proves no cut: it may be asleep, frozen or offline.
          silent:
            !cutOff && row['live'] !== 1 && missing.includes('termination'),
        }
      }),
  )
})
