import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { FailureReport } from './fields.ts'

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

/** What stopped a Falha from being repeated, or `owner`: it waits for her.
 * The row outlives the reports, so it takes these words and no others. */
export const FAILURE_LACKS = [
  'file',
  'browser',
  'app',
  'device',
  'network',
  'account',
  'server',
  'steps',
  'owner',
] as const
export type FailureLack = (typeof FAILURE_LACKS)[number]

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
})

/** Whether `version` came after `than`, both of the same `client`. The site's
 * begin with the time of their commit, so their text is in order; the app's
 * are its version code, a number (#2930). */
const isLater = (
  client: FailureReport['client'],
  version: string,
  than: string,
) =>
  client === 'site'
    ? version > than
    : version.localeCompare(than, 'en', { numeric: true }) > 0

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

/** Counts `report` in its Falha, a new one when none is equal. Null when it
 * would be the day's one too many new Falha: with invented codes, a flood
 * would fill the disk and the admins' phones. The button's are counted
 * apart: neither flood keeps the other out. `vouched`: the server itself or
 * a Conta reports it. */
export const joinFailure = (
  db: DatabaseSync,
  report: FailureReport,
  today: string,
  newPerDay: number,
  vouched: boolean,
): { failure: number; news: FailureNews | null } | null => {
  const said = signatureOf(report)
  const signature = JSON.stringify(said)
  const version = report.version ?? null
  const times = Math.max(1, report.times ?? 1)
  const known = db
    .prepare('SELECT * FROM failures WHERE signature = ?')
    .get(signature) as unknown as Known | undefined
  if (known === undefined) {
    const { n } = db
      .prepare(
        `SELECT COUNT(*) AS n FROM failures
         WHERE first_on = ? AND (signature ->> 'button' IS NULL) = ?`,
      )
      .get(today, said.button === undefined ? 1 : 0)!
    if (Number(n) >= newPerDay) return null
    const failure = Number(
      db
        .prepare(
          `INSERT INTO failures
             (signature, state, count, first_version, last_version, first_on, last_on, vouched)
           VALUES (?1, 'new', ?4, ?2, ?2, ?3, ?3, ?5)`,
        )
        .run(signature, version, today, times, Number(vouched)).lastInsertRowid,
    )
    const news = { ...said, failure, state: 'new', version } as const
    return { failure, news: { ...news, fixedIn: null } }
  }
  const { id, fixed_in: fixedIn } = known
  const returned =
    known.state === 'fixed' &&
    version !== null &&
    fixedIn !== null &&
    isLater(report.client, version, fixedIn)
  const { first, last } = versionsOf(report, known)
  db.prepare(
    `UPDATE failures SET state = ?1, count = count + ?2,
       lacking = CASE WHEN state = ?1 THEN lacking END,
       first_version = ?3, last_version = ?4, last_on = ?5,
       vouched = max(vouched, ?7) WHERE id = ?6`,
  ).run(
    returned ? 'returned' : known.state,
    times,
    first,
    last,
    today,
    id,
    Number(vouched),
  )
  return {
    failure: id,
    news: returned
      ? { ...said, failure: id, state: 'returned', version, fixedIn }
      : null,
  }
}
