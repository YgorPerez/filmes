// The one issue a confirmed regression of the daily run keeps open (#5898).
// While it is open with the label `device-regression`, no APK is released
// (`frontend/scripts/finder-release.ts`); merges go on.
//
// It leaves in one of two ways. The daily run closes it when a later commit
// passes on the same device, for each regression in it. Or the Owner releases
// it, by closing it as not planned or by taking the label off: the same
// regressions against the same release then open no other.
//
// A comment at the end of the body has the regressions for the next run to read.

import {
  DEVICE_IDS,
  FLOWS,
  METRIC_UNITS,
  type DeviceFlow,
  type DeviceId,
  type DeviceMetric,
  type DeviceRunResult,
} from './schema.ts'
import { median } from './verdict.ts'

/** `finder-release.ts` looks for the same label. */
export const REGRESSION_LABEL = 'device-regression'
export const REGRESSION_TITLE = 'Device regression since the last release'

const COMMITS_SHOWN = 100
const SUBJECT_LENGTH = 120

export type DailyBuild = { readonly id: string; readonly commit: string }
export type DailyBuilds = {
  /** The last released version. */
  readonly base: DailyBuild
  /** `master`. */
  readonly candidate: DailyBuild
}

export type DailyCommit = { readonly sha: string; readonly subject: string }

/** A metric that got worse in both runs of one device. */
export type Regression = {
  readonly device: DeviceId
  readonly model: string
  readonly flow: DeviceFlow
  readonly metric: DeviceMetric
  readonly runs: readonly DeviceRunResult[]
}

/** What one device says of a metric. */
export type Measurement = Pick<Regression, 'device' | 'flow' | 'metric'>

/** A regression as the issue keeps it: the release it is against and the last
 * commit that had it. */
type Waiting = Measurement & {
  readonly base: string
  readonly candidate: string
}

export type RegressionIssue = {
  readonly number: number
  readonly title: string
  body: string
  state: 'open' | 'closed'
  /** The Owner let the release go on with it. */
  released: boolean
}

export type RegressionIssues = {
  /** Every one, open or closed. */
  list: () => Promise<readonly RegressionIssue[]>
  open: (title: string, body: string) => Promise<number>
  update: (number: number, body: string) => Promise<void>
  /** Closes it as fixed. */
  close: (number: number, comment: string) => Promise<void>
}

export type IssueOutcome =
  | { readonly action: 'none' }
  | {
      readonly action:
        | 'opened'
        | 'updated'
        | 'already_open'
        | 'released'
        | 'closed'
      readonly number: number
    }
  | { readonly action: 'failed'; readonly reason: string }

export type DayOfRegressions = {
  readonly date: string
  readonly builds: DailyBuilds
  readonly confirmed: readonly Regression[]
  /** What passed, and in no run of the day got worse. */
  readonly passed: readonly Measurement[]
  readonly commits: () => Promise<readonly DailyCommit[]>
}

const MARKER = /\n*<!-- device-suite-daily (\[.*\]) -->\s*$/

function isWaiting(value: unknown): value is Waiting {
  if (typeof value !== 'object' || value === null) return false
  const { device, flow, metric, base, candidate } = value as Partial<Waiting>
  return (
    DEVICE_IDS.includes(device!) &&
    FLOWS.includes(flow!) &&
    typeof metric === 'string' &&
    metric in METRIC_UNITS &&
    typeof base === 'string' &&
    typeof candidate === 'string'
  )
}

/** The regressions an issue waits for; none when its comment was edited away,
 * and then only a person closes it. */
export function waitingIn({ body }: Pick<RegressionIssue, 'body'>): Waiting[] {
  const list = MARKER.exec(body)?.[1]
  if (list === undefined) return []
  try {
    const parsed = JSON.parse(list) as unknown[]
    return parsed.every(isWaiting) ? parsed : []
  } catch {
    // Edited by hand: the same as without the comment.
    return []
  }
}

/** The one that holds the release. */
export const blockingIn = (issues: readonly RegressionIssue[]) =>
  issues.find(({ state, released }) => state === 'open' && !released)

export const sameMeasurement = (a: Measurement, b: Measurement) =>
  a.device === b.device && a.flow === b.flow && a.metric === b.metric

const withMarker = (text: string, waiting: readonly Waiting[]) =>
  `${text.trimEnd()}\n\n<!-- device-suite-daily ${JSON.stringify(waiting)} -->\n`

const rounded = (value: number) => Number(value.toFixed(2))

function numbersOf({ flow, metric, runs }: Regression) {
  return runs.map(({ comparisons, noise, exceedingPairs, unit }, i) => {
    const middle = (field: 'baseValue' | 'candidateValue' | 'delta') =>
      rounded(median(comparisons.map((pair) => pair[field] ?? 0)))
    return `| ${flow} / ${metric} (${unit}) | ${i + 1} | ${middle('baseValue')} | ${middle('candidateValue')} | +${middle('delta')} | ${rounded(noise ?? 0)} | ${exceedingPairs} of ${comparisons.length} |`
  })
}

function tablesOf(regressions: readonly Regression[]) {
  const devices = [...new Set(regressions.map(({ device }) => device))]
  return devices.flatMap((device) => {
    const own = regressions.filter((item) => item.device === device)
    return [
      `### ${own[0]!.model} (\`${device}\`)`,
      '',
      '| Flow / metric | Run | Last release | `master` | Loss | Noise | Pairs above the noise |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...own.flatMap(numbersOf),
      '',
    ]
  })
}

/** As code, a subject mentions nobody and links to no issue. */
const commitLine = ({ sha, subject }: DailyCommit) =>
  `- ${sha.slice(0, 9)} \`${subject.replaceAll('`', '').slice(0, SUBJECT_LENGTH)}\``

async function sectionOf(
  { date, builds, commits }: DayOfRegressions,
  regressions: readonly Regression[],
) {
  const since = await commits()
  const more = since.length - COMMITS_SHOWN
  return [
    `## Measured on ${date}`,
    '',
    `Last release: \`${builds.base.id}\` (${builds.base.commit.slice(0, 9)}). \`master\`: ${builds.candidate.commit.slice(0, 9)}. Each number is the median of three alternating pairs, and the second run repeats the first.`,
    '',
    ...tablesOf(regressions),
    `### Commits since the release (${since.length})`,
    '',
    ...since.slice(0, COMMITS_SHOWN).map(commitLine),
    ...(more > 0 ? [`- and ${more} more`] : []),
  ].join('\n')
}

const INTRODUCTION = `The daily run of the device suite (#5891) found \`master\` slower than the last released version, and a repeat on the same device confirmed it.

**No APK is released while this is open with the label \`${REGRESSION_LABEL}\`. Merges go on.**

- **To fix it:** name this issue in the PR without \`Closes\`. The daily run closes it once a later commit passes on the same device.
- **To release anyway (the Owner):** close it as not planned, or take the label off.
`

/** Opens, completes or closes the issue after a day's runs. */
export async function settle(
  issues: RegressionIssues,
  day: DayOfRegressions,
): Promise<IssueOutcome> {
  const { builds, confirmed, passed } = day
  const known = await issues.list()
  const blocking = blockingIn(known)
  const waiting = blocking === undefined ? [] : waitingIn(blocking)
  const [base, candidate] = [builds.base.commit, builds.candidate.commit]
  const has = (list: readonly Waiting[], item: Measurement) =>
    list.some((one) => one.base === base && sameMeasurement(one, item))

  const releasing = known.find(
    (issue) =>
      issue.released && confirmed.some((item) => has(waitingIn(issue), item)),
  )
  const accepted = known.filter(({ released }) => released).flatMap(waitingIn)
  const fresh = confirmed.filter(
    (item) => !has(waiting, item) && !has(accepted, item),
  )
  const left = waiting
    // The same commit passing later is noise, not a fix.
    .filter(
      (one) =>
        one.base !== base ||
        one.candidate === candidate ||
        !passed.some((item) => sameMeasurement(one, item)),
    )
    .map((one) =>
      one.base === base && confirmed.some((item) => sameMeasurement(one, item))
        ? { ...one, candidate }
        : one,
    )
  const next = [
    ...left,
    ...fresh.map(({ device, flow, metric }) => ({
      device,
      flow,
      metric,
      base,
      candidate,
    })),
  ]

  if (blocking === undefined) {
    if (fresh.length > 0) {
      const body = `${INTRODUCTION}\n${await sectionOf(day, fresh)}`
      const number = await issues.open(REGRESSION_TITLE, withMarker(body, next))
      return { action: 'opened', number }
    }
    return releasing === undefined
      ? { action: 'none' }
      : { action: 'released', number: releasing.number }
  }

  const { number, body } = blocking
  if (waiting.length > 0 && next.length === 0) {
    await issues.close(
      number,
      `Measured as fixed on ${day.date}: \`master\` at ${candidate.slice(0, 9)} passes on the same device against \`${builds.base.id}\`.`,
    )
    return { action: 'closed', number }
  }
  if (JSON.stringify(next) !== JSON.stringify(waiting)) {
    const text = body.replace(MARKER, '')
    const added = fresh.length > 0 ? `\n\n${await sectionOf(day, fresh)}` : ''
    await issues.update(number, withMarker(`${text}${added}`, next))
    return { action: 'updated', number }
  }
  return confirmed.length > 0
    ? { action: 'already_open', number }
    : { action: 'none' }
}
