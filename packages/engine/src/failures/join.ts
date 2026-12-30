import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { LOW_FPS, SLOW } from './codes.ts'
import type { FailureReport } from './fields.ts'
import type { FailureLack } from './words.ts'

// Equal Relatórios de falha are one Falha (#2927). What makes them equal is technical and nothing else: never the
// title or the Conta. The Falha's row has no personal data, so it stays after its reports expire, and one seen
// months ago is not new again.

/** `returned` ("voltou") is only given here, when a fixed one fails in a later version. */
export const FAILURE_STATES = [
  'new',
  'investigating',
  'fixed',
  'not_repeated',
  'ignored',
  'returned',
] as const
export type FailureState = (typeof FAILURE_STATES)[number]

/** What makes two reports the same Falha, as the row keeps it. A part no
 * report had before is left out while it is undefined: the ones already kept
 * go on matching. */
export interface FailureSignature {
  readonly client: FailureReport['client']
  readonly operation: FailureReport['operation']
  readonly code: string
  /** The browser's engine. */
  readonly engine?: string | undefined
  /** Only of a report by "Relatar problema" about nothing that failed
   * (#2928): a number of its own, so that it joins no other. */
  readonly button?: string | undefined
  /** Our innermost line in the stack, as its file and function (#2929). */
  readonly at?: string | undefined
  /** Only of a slow screen (#3167) or low-FPS screen (#4420), which has no
   * line in the code: its route, with the parameters' names. */
  readonly route?: string | undefined
  /** Only of a report a test marks (#5919): it never counts as real use. */
  readonly test?: true | undefined
}

/** What every query and every engine call goes through: a place there would
 * make all of them one Falha. */
const PLUMBING =
  /^packages\/engine\/src\/(?:sqlite|runtime)\/|^frontend\/src\/platform\/(?:engine|server-env)\.ts$/

/** The line itself stays out: any edit above it moves it, and a fixed Falha
 * would come back as a new one. */
const placeOf = ({ stack = [] }: FailureReport) => {
  const known = stack.filter(({ file = '' }) =>
    /^(?:frontend|packages)\//.test(file),
  )
  const ours = known.find(({ file = '' }) => !PLUMBING.test(file)) ?? known[0]
  return ours && [ours.file, ours.name].filter(Boolean).join(' ')
}

/** The code of a report by the button when nothing had failed. */
const REPORTED = 'reported'

const signatureOf = (report: FailureReport): FailureSignature => ({
  client: report.client,
  operation: report.operation,
  code: report.code,
  engine: report.device?.engine,
  button: report.button && report.code === REPORTED ? randomUUID() : undefined,
  at: placeOf(report),
  route:
    report.code === SLOW || report.code === LOW_FPS ? report.route : undefined,
  test: report.device?.test || undefined,
})

/** Whether `version` came after `than`, both of the same `client`. The site's
 * begin with the time of their commit, so their text is in order; the app's
 * are its version code, a number (#2930). */
const isLater = (
  client: FailureReport['client'],
  version: string,
  than: string,
) =>
  client === 'phone' || client === 'tv'
    ? version.localeCompare(than, 'en', { numeric: true }) > 0
    : version > than

/** What an admin is told at once: a Falha never seen, a fixed one that came
 * back, or where the hourly routine left one (#2933). */
export interface FailureNews extends FailureSignature {
  readonly failure: number
  readonly state: FailureState
  readonly version: string | null
  /** The version that should have fixed it. */
  readonly fixedIn: string | null
  readonly lacking?: readonly FailureLack[]
}

interface Known {
  id: number
  state: FailureState
  fixed_in: string | null
  first_version: string | null
  last_version: string | null
  vouched: number
  told_on: string | null
}

/** The first and the last version `known` failed in, with `report`. One that
 * waited offline may be of an older version than the first. */
function versionsOf({ client, version }: FailureReport, known: Known) {
  const { first_version: first, last_version: last } = known
  if (!version) return { first, last }
  return {
    first: first && isLater(client, version, first) ? first : version,
    last: last && isLater(client, last, version) ? last : version,
  }
}

/** What joining takes besides the report. */
interface Joining {
  readonly today: string
  /** The server itself or a Conta reports it. */
  readonly vouched: boolean
  readonly limits: {
    readonly new_failures_per_day: number
    readonly nameless_failures_per_day: number
    readonly nameless_pushes_per_day: number
  }
}

/** Whether the day has room for another new Falha of this kind. The server's
 * own, the Contas', the nameless and the button's are counted apart: a flood
 * of one keeps no other out. */
const hasRoom = (
  db: DatabaseSync,
  { client, button }: FailureSignature,
  { today, vouched, limits }: Joining,
) => {
  const { n } = db
    .prepare(
      `SELECT COUNT(*) AS n FROM failures
       WHERE first_on = ? AND vouched = ? AND (signature ->> 'client' = 'server') = ?
         AND (signature ->> 'button' IS NULL) = ?`,
    )
    .get(
      today,
      Number(vouched),
      Number(client === 'server'),
      Number(button === undefined),
    )!
  const most = vouched
    ? limits.new_failures_per_day
    : limits.nameless_failures_per_day
  return Number(n) < most
}

/** Whether the admins are told now: never of a test's, always of one the server
 * or a Conta reports, and of a few nameless ones a day. */
const mayTell = (
  db: DatabaseSync,
  { test }: FailureSignature,
  { today, vouched, limits }: Joining,
) => {
  if (test) return false
  if (vouched) return true
  const { n } = db
    .prepare(
      'SELECT COUNT(*) AS n FROM failures WHERE told_on = ? AND vouched = 0',
    )
    .get(today)!
  return Number(n) < limits.nameless_pushes_per_day
}

interface Joined {
  readonly failure: number
  readonly news: FailureNews | null
}

/** A Falha never seen. Null when it would be the day's one too many. */
const newFailure = (
  db: DatabaseSync,
  said: FailureSignature,
  { version, times }: { version: string | null; times: number },
  joining: Joining,
): Joined | null => {
  if (!hasRoom(db, said, joining)) return null
  const { today, vouched } = joining
  const told = mayTell(db, said, joining)
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO failures
         (signature, state, count, first_version, last_version, first_on, last_on, vouched, told_on)
       VALUES (?1, 'new', ?4, ?2, ?2, ?3, ?3, ?5, ?6)`,
    )
    .run(
      JSON.stringify(said),
      version,
      today,
      times,
      Number(vouched),
      told ? today : null,
    )
  const failure = Number(lastInsertRowid)
  const news = { ...said, failure, state: 'new', version } as const
  return { failure, news: told ? { ...news, fixedIn: null } : null }
}

/** Whether `report` is of a version later than the one that fixed `known`. */
const hasReturned = (
  { client, version }: FailureReport,
  { state, fixed_in: fixedIn }: Known,
) =>
  state === 'fixed' &&
  version !== undefined &&
  fixedIn !== null &&
  isLater(client, version, fixedIn)

/** Counts `report` in its Falha, a new one when none is equal. Null when it
 * would be the day's one too many new Falha: with invented reports, a flood
 * would fill the disk and the admins' phones. */
export const joinFailure = (
  db: DatabaseSync,
  report: FailureReport,
  joining: Joining,
): Joined | null => {
  const { today, vouched } = joining
  const said = signatureOf(report)
  const { version = null } = report
  const times = Math.max(1, report.times ?? 1)
  const known = db
    .prepare('SELECT * FROM failures WHERE signature = ?')
    .get(JSON.stringify(said)) as unknown as Known | undefined
  if (known === undefined)
    return newFailure(db, said, { version, times }, joining)
  const { id, fixed_in: fixedIn } = known
  const returned = hasReturned(report, known)
  const state = returned ? 'returned' : known.state
  // One that only nameless reports knew, past the day's few, is told by the first that is not.
  const untold =
    known.told_on === null && ['new', 'returned'].includes(state) && vouched
  const tell = (returned || untold) && mayTell(db, said, joining)
  const toldOn = returned ? null : known.told_on
  const { first, last } = versionsOf(report, known)
  db.prepare(
    `UPDATE failures SET state = ?1, count = count + ?2,
       lacking = CASE WHEN state = ?1 THEN lacking END,
       first_version = ?3, last_version = ?4, last_on = ?5,
       vouched = max(vouched, ?6), told_on = ?7 WHERE id = ?8`,
  ).run(
    state,
    times,
    first,
    last,
    today,
    Number(vouched),
    tell ? today : toldOn,
    id,
  )
  return {
    failure: id,
    news: tell ? { ...said, failure: id, state, version, fixedIn } : null,
  }
}
