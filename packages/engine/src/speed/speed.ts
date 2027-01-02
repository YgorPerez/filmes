import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { requireAdmin } from '../households/playback-gate.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { expiringFile } from '../sqlite/expiring.ts'
import {
  castDigest,
  CLOSED_DAYS,
  COHORTS_SCHEMA,
  CUT_SCHEMA,
  LIVE_SCHEMA,
  PENDING_SCHEMA,
  STARTS_SCHEMA,
  TIMELINE_SCHEMA,
} from './starts-schema.ts'

// How fast the site's pages are for real people (#3484, spec #3469 D20): four facts of each page a browser loaded,
// and nothing else. A database of its own (`FILMES_SPEED_DB`; ADR 0010, "Page speeds"), with no row per visit: only how
// many times each time was seen on a day. So nothing says that two times came from one visit, nor at what hour, and
// the access log has nothing to be matched with. Nor can a flood fill the disk. The films' starts are in the same file, by
// rules of their own (`starts.ts`).

/** The kinds of page, in the order an admin reads them. */
const PAGES = [
  'home',
  'explore',
  'film',
  'series',
  'name',
  'profile',
  'session',
  'other',
] as const
/** A tablet is a phone here. */
const DEVICES = ['phone', 'computer'] as const

export type SpeedPage = (typeof PAGES)[number]
export type SpeedDevice = (typeof DEVICES)[number]

/** What a browser says of a page it loaded; the times in milliseconds. */
export interface PageSpeedReport {
  readonly page: SpeedPage
  readonly device: SpeedDevice
  /** Until its main content was on the screen. */
  readonly content?: number | undefined
  /** Until it answered the slowest of the first interactions; none when
   * there was none. */
  readonly answer?: number | undefined
}

const MEASURES = ['content', 'answer'] as const

const playbackTables = [
  'open_starts',
  'cast_markers',
  'cast_links',
  'playback_starts',
  'playback_cohorts',
  'cohort_weeks',
  'cohort_parts',
  'closed_starts',
  'playback_timelines',
  'cut_plays',
  'live_plays',
]
const { use: withSpeeds, expiryLayer: speedExpiryLayer } = expiringFile({
  path: 'speed',
  what: 'page speeds',
  registerFunctions(db) {
    db.function('cast_digest', { deterministic: true }, (id) =>
      castDigest(String(id)),
    )
  },
  // `WITHOUT ROWID`: a row's number would say which came first.
  migrations: [
    `
    CREATE TABLE speeds (
      day TEXT NOT NULL,
      page TEXT NOT NULL,
      device TEXT NOT NULL,
      measure TEXT NOT NULL,
      ms INTEGER NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY (day, page, device, measure, ms)
    ) STRICT, WITHOUT ROWID;
    `,
    STARTS_SCHEMA,
    TIMELINE_SCHEMA,
    `ALTER TABLE open_starts ADD COLUMN day TEXT;
     UPDATE open_starts SET day=(SELECT min(day) FROM playback_timelines t WHERE t.id=open_starts.id);`,
    PENDING_SCHEMA,
    // Older digests have no sample evidence. Keep them out of production.
    'ALTER TABLE cast_markers ADD COLUMN control INTEGER NOT NULL DEFAULT 1;',
    // The first sweep may already be on the day the sender expires. Seed
    // from both halves before that sweep, never from the upgrade date.
    `INSERT INTO cast_markers (digest,day,control)
      SELECT cast_digest(id),min(day),max(control) FROM playback_timelines
      WHERE mode='cast' GROUP BY id
      ON CONFLICT(digest) DO UPDATE SET
        day=min(day,excluded.day), control=max(control,excluded.control)`,
    // v3 never stored a provisional verdict. If the first sweep beats
    // normal judgment, count the start as unmeasured on its original day.
    // Give every part the same fallback since the last deletion counts it.
    `UPDATE open_starts SET provisional=(
      SELECT json_object(
        'mode',min(mode),
        'sample',CASE
          WHEN count(DISTINCT sample) FILTER (WHERE sample NOT IN ('real','own-copy','controlled'))=1
            THEN min(sample) FILTER (WHERE sample NOT IN ('real','own-copy','controlled'))
          WHEN max(control)=1 THEN 'controlled'
          WHEN max(sample='own-copy') THEN 'own-copy'
          ELSE 'real' END,
        'verdict','inconclusive','reason','unmeasured',
        'cancelled',0,'retries',0,'stages',json('{}'))
      FROM playback_timelines t WHERE t.id=open_starts.id GROUP BY t.id
    ) WHERE day IS NOT NULL AND provisional IS NULL`,
    // A v3 Cast without a timeline can outlive the three-day tombstone.
    // Its last receipt was five minutes before the v3 quiet deadline.
    // Never restart the clock on migration or replace better evidence.
    `INSERT OR IGNORE INTO cast_markers (digest,day,control)
      SELECT cast_digest(id),date(min(quiet_at)/1000-300,'unixepoch'),
        max(CASE WHEN (CASE WHEN json_valid(report) THEN report ->> 'sample' END) IN ('real','own-copy')
          THEN 0 ELSE 1 END)
      FROM open_starts WHERE part IN ('sender','receiver') AND day IS NULL
      GROUP BY id;`,
    // Closed v3 rows have neither mode nor sample. Only a digest can be
    // matched by a late Cast half. Keep unknown samples out of production.
    `INSERT OR IGNORE INTO cast_markers (digest,day,control)
      SELECT cast_digest(id),day,1 FROM closed_starts c
      WHERE length(replace(id,'-',''))=32 AND id NOT GLOB '*[^0-9a-f-]*'
        AND NOT EXISTS (SELECT 1 FROM playback_timelines t WHERE t.id=c.id);`,
    // The other v3 starts without a timeline are as old as that receipt.
    // Without a day they never expire, and closing would date them anew.
    // The same fallback verdict counts them if the first sweep is late.
    `WITH told AS (
      SELECT id, quiet_at,
        CASE WHEN part='whole' THEN body ->> 'mode' ELSE 'cast' END AS mode,
        coalesce(body ->> 'sample','controlled') AS sample
      FROM (SELECT *, CASE WHEN json_valid(report) THEN report END AS body
        FROM open_starts WHERE day IS NULL)
    ), pending AS (
      SELECT id, date(min(quiet_at)/1000-300,'unixepoch') AS day,
        min(mode) AS mode,
        CASE
          WHEN count(DISTINCT sample) FILTER (WHERE sample NOT IN ('real','own-copy','controlled'))=1
            THEN min(sample) FILTER (WHERE sample NOT IN ('real','own-copy','controlled'))
          WHEN max(sample NOT IN ('real','own-copy')) THEN 'controlled'
          WHEN max(sample='own-copy') THEN 'own-copy'
          ELSE 'real' END AS sample
      FROM told GROUP BY id
    )
    UPDATE open_starts SET day=pending.day,
      provisional=CASE WHEN pending.mode IS NOT NULL THEN json_object(
        'mode',pending.mode,'sample',pending.sample,
        'verdict','inconclusive','reason','unmeasured',
        'cancelled',0,'retries',0,'stages',json('{}')) END
    FROM pending WHERE pending.id=open_starts.id`,
    COHORTS_SCHEMA,
    CUT_SCHEMA,
    LIVE_SCHEMA,
  ],
  tables: ['speeds', ...playbackTables],
  utcTables: playbackTables,
  // Cast clocks can straddle midnight, so the last detail of a play may be of the day after. Only its digest and the
  // control flag live until then; what joins the digest to a row goes with the row's own detail.
  sooner: {
    cast_markers: 8,
    cast_links: 7,
    open_starts: 7,
    closed_starts: CLOSED_DAYS,
    playback_timelines: 7,
    cut_plays: 7,
    live_plays: 7,
  },
})
export { speedExpiryLayer, withSpeeds }

const isTime = (value: unknown) =>
  value === undefined || (typeof value === 'number' && value >= 0)

/** Whether `value` has the four facts and nothing beside them. */
function isReport(value: unknown): value is PageSpeedReport {
  if (typeof value !== 'object' || value === null) return false
  const { page, device, content, answer, ...rest } = value as Record<
    string,
    unknown
  >
  return (
    Object.keys(rest).length === 0 &&
    PAGES.some((known) => known === page) &&
    DEVICES.some((known) => known === device) &&
    isTime(content) &&
    isTime(answer) &&
    (content ?? answer) !== undefined
  )
}

/** A page this slow and a slower one are the same bad news. */
const MOST_MS = 60_000

/** With two figures: 1843 is 1800, and 96 is 96. */
const rounded = (ms: number) =>
  Number(Math.min(Math.round(ms), MOST_MS).toPrecision(2))

/** Counts one page a browser loaded; refuses what says anything but the four
 * facts. */
export const keepPageSpeed = Effect.fnUntraced(function* (value: unknown) {
  if (!isReport(value))
    return yield* engineError(
      'invalid_usage',
      'a medida de velocidade só tem o tipo da página, o aparelho e os dois tempos',
    )
  const { today } = yield* Run
  yield* withSpeeds(today, (db) => {
    const count = db.prepare(
      `INSERT INTO speeds VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT DO UPDATE SET count = count + 1`,
    )
    for (const measure of MEASURES) {
      const ms = value[measure]
      if (ms !== undefined)
        count.run(today, value.page, value.device, measure, rounded(ms))
    }
  })
})

/** Of how many pages, and how long: half took up to `median`, and one in ten
 * took longer than `slow`. */
export interface SpeedTimes {
  readonly count: number
  readonly median: number
  readonly slow: number
}

interface Speeds {
  readonly content: SpeedTimes | null
  readonly answer: SpeedTimes | null
}

/** A kind of page on a kind of device: its last 30 days together, and each
 * day that has a measure, the newest first. */
export interface PageSpeed extends Speeds {
  readonly page: SpeedPage
  readonly device: SpeedDevice
  readonly days: readonly (Speeds & { readonly day: string })[]
}

interface Counted {
  readonly day: string
  readonly page: string
  readonly device: string
  readonly measure: string
  readonly ms: number
  readonly count: number
}

/** `counted` has the fastest first. */
function timesOf(counted: readonly Counted[]): SpeedTimes | null {
  const count = counted.reduce((sum, row) => sum + row.count, 0)
  if (count === 0) return null
  const under = (part: number) => {
    let seen = 0
    return counted.find((row) => (seen += row.count) >= part * count)?.ms ?? 0
  }
  return { count, median: under(0.5), slow: under(0.9) }
}

const speedsOf = (counted: readonly Counted[]): Speeds => ({
  content: timesOf(counted.filter(({ measure }) => measure === 'content')),
  answer: timesOf(counted.filter(({ measure }) => measure === 'answer')),
})

const countedOf = (db: DatabaseSync) =>
  db
    .prepare('SELECT * FROM speeds ORDER BY ms')
    .all() as unknown as readonly Counted[]

/** How fast each kind of page is, for an admin. */
export const pageSpeeds = Effect.gen(function* () {
  yield* requireAdmin('só um admin lê a velocidade das páginas')
  const { today } = yield* Run
  const all = yield* withSpeeds(today, countedOf)
  return PAGES.flatMap((page) =>
    DEVICES.flatMap((device): PageSpeed[] => {
      const own = all.filter(
        (row) => row.page === page && row.device === device,
      )
      if (own.length === 0) return []
      const days = [...Map.groupBy(own, ({ day }) => day)]
        .map(([day, counted]) => ({ day, ...speedsOf(counted) }))
        .sort((a, b) => b.day.localeCompare(a.day))
      return [{ page, device, ...speedsOf(own), days }]
    }),
  )
})
