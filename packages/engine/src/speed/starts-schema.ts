import { createHash } from 'node:crypto'

export const castDigest = (id: string) =>
  createHash('sha256').update(id).digest('hex')

// The tables of the playback starts in `speed.sqlite` (`starts.ts`; ADR 0010, "Playback starts").

/** How many days the id of a start is known, the day it was closed included:
 * two whole ones at the least, and an app tells one for 47 hours
 * (`StartOutbox.KEPT_MS`). */
export const CLOSED_DAYS = 3

/** `open_starts` has what was told of a start that may not be over: its id and
 * when it will have been quiet for long enough, for minutes. `closed_starts`
 * has the ids alone, so that one told late is not counted again.
 * `playback_starts` is what is kept, in the order the starts ended. */
export const STARTS_SCHEMA = `
  CREATE TABLE open_starts (
    id TEXT NOT NULL,
    part TEXT NOT NULL,
    events INTEGER NOT NULL,
    last REAL NOT NULL,
    quiet_at INTEGER NOT NULL,
    report TEXT NOT NULL,
    PRIMARY KEY (id, part)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE closed_starts (
    id TEXT PRIMARY KEY,
    day TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE playback_starts (
    place INTEGER PRIMARY KEY,
    day TEXT NOT NULL,
    mode TEXT NOT NULL,
    sample TEXT NOT NULL,
    verdict TEXT NOT NULL,
    reason TEXT,
    start_ms INTEGER,
    start_by_ms INTEGER,
    cancelled INTEGER NOT NULL,
    retries INTEGER NOT NULL,
    stages TEXT NOT NULL
  ) STRICT;
`

// A separate lifetime from both the short deduplication window and totals.
export const TIMELINE_SCHEMA = `
  CREATE TABLE playback_timelines (
    id TEXT NOT NULL,
    part TEXT NOT NULL,
    mode TEXT NOT NULL,
    sample TEXT NOT NULL,
    control INTEGER NOT NULL,
    day TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    entries TEXT NOT NULL,
    PRIMARY KEY (id, part)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX timeline_day ON playback_timelines(day);
`

// Expiry runs on every access, including the hourly sweep without a player
// judge. Publish the last provisional verdict when expiry beats quiet time.
// Normal closure writes closed_starts before deleting the pending parts.
export const PENDING_SCHEMA = `
  ALTER TABLE open_starts ADD COLUMN provisional TEXT;
  CREATE TRIGGER count_expiring_start AFTER DELETE ON open_starts
  WHEN OLD.provisional IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM open_starts WHERE id=OLD.id)
    AND NOT EXISTS (SELECT 1 FROM closed_starts WHERE id=OLD.id)
  BEGIN
    INSERT INTO playback_starts
      (day, mode, sample, verdict, reason, start_ms, start_by_ms, cancelled, retries, stages)
    VALUES (OLD.day, OLD.provisional ->> 'mode', OLD.provisional ->> 'sample',
      OLD.provisional ->> 'verdict', OLD.provisional ->> 'reason',
      OLD.provisional ->> 'startMs', OLD.provisional ->> 'startByMs',
      OLD.provisional ->> 'cancelled', OLD.provisional ->> 'retries', OLD.provisional ->> 'stages');
  END;
  CREATE TABLE cast_markers (
    digest TEXT PRIMARY KEY,
    day TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
`

// What the protected totals are made of (`cohorts.ts`). Every table is
// `WITHOUT ROWID`, so that nothing says which play came first.
// - `playback_cohorts`: counts alone, until their week can be told. Starts from
//   before them are known by mode only.
// - `cohort_weeks` and `cohort_parts`: the weeks already split, by their
//   Monday, and the parts as they are told. A part has no value where its plays
//   have several. Once written they stay, whatever the rules become.
// - `cast_markers`: where a Cast was counted, for a TV that says later that it
//   was a test. It goes with the marker.
// The trigger takes the place of `count_expiring_start`: the three things it
// does for a start that expires unjudged are in one order.
export const COHORTS_SCHEMA = `
  CREATE TABLE playback_cohorts (
    day TEXT NOT NULL,
    control INTEGER NOT NULL,
    mode TEXT NOT NULL,
    version TEXT NOT NULL,
    route TEXT NOT NULL,
    opening TEXT NOT NULL,
    verdict TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (day, control, mode, version, route, opening, verdict)
  ) STRICT, WITHOUT ROWID;
  INSERT INTO playback_cohorts
    SELECT day, sample <> 'real', mode, 'unknown', 'unknown', 'unknown', verdict, count(*)
    FROM playback_starts WHERE sample <> 'own-copy'
    GROUP BY day, sample <> 'real', mode, verdict;
  CREATE TABLE cohort_weeks (day TEXT PRIMARY KEY) STRICT, WITHOUT ROWID;
  CREATE TABLE cohort_parts (
    day TEXT NOT NULL,
    control INTEGER NOT NULL,
    part INTEGER NOT NULL,
    mode TEXT,
    opening TEXT,
    route TEXT,
    version TEXT,
    passed INTEGER NOT NULL,
    missed INTEGER NOT NULL,
    inconclusive INTEGER NOT NULL,
    PRIMARY KEY (day, control, part)
  ) STRICT, WITHOUT ROWID;
  ALTER TABLE cast_markers ADD COLUMN place INTEGER;
  ALTER TABLE cast_markers ADD COLUMN version TEXT;
  ALTER TABLE cast_markers ADD COLUMN route TEXT;
  ALTER TABLE cast_markers ADD COLUMN opening TEXT;
  DROP TRIGGER count_expiring_start;
  CREATE TRIGGER count_expiring_start AFTER DELETE ON open_starts
  WHEN OLD.provisional IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM open_starts WHERE id=OLD.id)
    AND NOT EXISTS (SELECT 1 FROM closed_starts WHERE id=OLD.id)
  BEGIN
    INSERT INTO playback_starts
      (day, mode, sample, verdict, reason, start_ms, start_by_ms, cancelled, retries, stages)
    VALUES (OLD.day, OLD.provisional ->> 'mode', OLD.provisional ->> 'sample',
      OLD.provisional ->> 'verdict', OLD.provisional ->> 'reason',
      OLD.provisional ->> 'startMs', OLD.provisional ->> 'startByMs',
      OLD.provisional ->> 'cancelled', OLD.provisional ->> 'retries', OLD.provisional ->> 'stages');
    UPDATE cast_markers SET place=(SELECT max(place) FROM playback_starts),
      version=OLD.provisional ->> 'version', route=OLD.provisional ->> 'route', opening=OLD.provisional ->> 'opening'
    WHERE OLD.part <> 'whole' AND digest=cast_digest(OLD.id);
    INSERT INTO playback_cohorts
    SELECT OLD.day, OLD.provisional ->> 'sample' <> 'real',
      OLD.provisional ->> 'mode', coalesce(OLD.provisional ->> 'version', 'unknown'),
      coalesce(OLD.provisional ->> 'route', 'unknown'), coalesce(OLD.provisional ->> 'opening', 'unknown'),
      OLD.provisional ->> 'verdict', 1
    WHERE OLD.provisional ->> 'sample' <> 'own-copy'
    ON CONFLICT DO UPDATE SET count = count + 1;
  END;
`
