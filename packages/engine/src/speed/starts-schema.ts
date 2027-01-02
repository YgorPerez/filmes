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
