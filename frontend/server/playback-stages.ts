// How long each stage of a play takes, on the server and in the players
// (#3236): the "before" and the "after" of films starting sooner (#3235).
//
// Kept as counts alone: how many times a stage took about so long, by client,
// coarse device class, route, how it ended and UTC day. No play has a row
// of its own, and no title, link, file, address, account, Casa, profile or
// device is ever stored or logged. `FILMES_PLAYBACK_STAGES` names the file, in
// the volume so a new container goes on counting; without it, the counts live
// in memory. `data:playback` reads it (`scripts/data-store.ts`).

import { uhdOriginOf } from './addons/release'
import type { Stream } from './addons/stremio'
import type { discoveryOf } from '@filmes/engine/failure-fields'
import { AsyncLocalStorage } from 'node:async_hooks'
import { DatabaseSync } from 'node:sqlite'
import {
  DEVICE_CLASSES,
  PLAY_CLIENTS,
  PLAY_ENDS,
  PLAY_ROUTES,
  PLAY_STAGES,
  PLAY_TROUBLES,
  type PlayEnd,
} from '@filmes/finder/playback-outcome'

/** Whose stage it is. For the resolver, `route` is `debrid` when the Casa has
 * Real-Debrid, `torrent` when it has not, and `list` when the client only
 * asked for the files. */
type Labels = { client: string; device: string; route: string }
/** `left`: a play she gave up before its first frame. */
type Ended = (typeof PLAY_ENDS)[PlayEnd]
type Stage = { stage: string; ms: number; ended: Ended }

/** The days kept, so that a change can be compared with a month before it. */
const KEPT_DAYS = 90
const DAY = 86_400_000
/** Times are counted in steps of this many milliseconds. */
const STEP = 100
/** Anything longer counts as this long. */
const LONGEST = 600_000

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS stage_counts (
    day TEXT NOT NULL,
    client TEXT NOT NULL,
    device TEXT NOT NULL,
    route TEXT NOT NULL,
    stage TEXT NOT NULL,
    ended TEXT NOT NULL,
    step INTEGER NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (day, client, device, route, stage, ended, step)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS resume_counts (
    day TEXT NOT NULL,
    mode TEXT NOT NULL,
    first TEXT NOT NULL,
    reason TEXT NOT NULL,
    opened TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (day, mode, first, reason, opened)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS copy_counts (
    day TEXT NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (day, mode, status)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS conversion_counts (
    day TEXT NOT NULL,
    mode TEXT NOT NULL,
    copy TEXT NOT NULL,
    wait INTEGER NOT NULL,
    ended TEXT NOT NULL,
    up_to INTEGER NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (day, mode, copy, wait, ended, up_to)
  ) STRICT, WITHOUT ROWID`

/** One automatic resume on a TV, in the words of `resume-counts.ts`: how the
 * file the list puts first had opened there, why it stayed or not, and how the
 * one that opened had. */
type Resume = { mode: string; first: string; reason: string; opened: string }
type Copies = { mode: string; status: string }
/** One conversion on a TV, in the words of `conversion-counts.ts`: `wait`, the
 * seconds it was given, and its time as a band, `upTo` so many. */
type Conversion = {
  mode: string
  copy: string
  wait: number
  ended: string
  upTo: number
}

type Counted = Labels & {
  stage: string
  ended: Ended
  step: number
  count: number
}
type Measured = Labels & {
  stage: string
  ended: Ended
  count: number
  medianMs: number
}

/** The time half of `rows`, one stage's by ascending time, took or beat. */
function median(rows: readonly Counted[]) {
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  let seen = 0
  for (const row of rows) {
    seen += row.count
    if (seen * 2 >= total) return row.step * STEP
  }
  return 0
}

/** Each stage of `rows`, which come sorted, with its median. */
function measured(rows: Counted[]) {
  const groups = Object.values(
    Object.groupBy(rows, (r) =>
      [r.client, r.device, r.route, r.stage, r.ended].join(' '),
    ),
  ) as Counted[][]
  return groups.map((group): Measured => {
    const { client, device, route, stage, ended } = group[0]!
    const count = group.reduce((sum, row) => sum + row.count, 0)
    const medianMs = median(group)
    return { client, device, route, stage, ended, count, medianMs }
  })
}

const ends = Object.keys(PLAY_ENDS) as PlayEnd[]
const endOf = new Map<string, Ended>(Object.entries(PLAY_ENDS))

/** How many plays each client had, by how they ended: each one says a single
 * `PLAY_ENDS`. */
function playsOf(stages: readonly Measured[]) {
  type Plays = Labels & { started: number; failed: number; left: number }
  const plays = new Map<string, Plays>()
  for (const { client, device, route, stage, count } of stages) {
    const ended = endOf.get(stage)
    if (!ended) continue
    const key = [client, device, route].join(' ')
    const known = plays.get(key)
    const none = { started: 0, failed: 0, left: 0 }
    const row = known ?? { client, device, route, ...none }
    row[ended === 'ok' ? 'started' : ended] += count
    plays.set(key, row)
  }
  return [...plays.values()]
}

export function playbackStages(
  path = ':memory:',
  now: () => number = Date.now,
) {
  // Short: a play does not wait on another process's lock.
  const db = new DatabaseSync(path, { timeout: 500 })
  if (path !== ':memory:')
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL')
  db.exec(SCHEMA)
  const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10)
  const add = db.prepare(
    `INSERT INTO stage_counts VALUES (?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT DO UPDATE SET count = count + 1`,
  )
  const expire = db.prepare('DELETE FROM stage_counts WHERE day <= ?')
  const addResume = db.prepare(
    `INSERT INTO resume_counts VALUES (?, ?, ?, ?, ?, 1)
     ON CONFLICT DO UPDATE SET count = count + 1`,
  )
  const addCopy = db.prepare(
    `INSERT INTO copy_counts VALUES (?, ?, ?, 1)
     ON CONFLICT DO UPDATE SET count = count + 1`,
  )
  const expireResumes = db.prepare('DELETE FROM resume_counts WHERE day <= ?')
  const expireCopies = db.prepare('DELETE FROM copy_counts WHERE day <= ?')
  /** All of `run`, or nothing. */
  function together(run: () => void) {
    db.exec('BEGIN IMMEDIATE')
    try {
      run()
      db.exec('COMMIT')
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }
  function record({ client, device, route }: Labels, stages: Stage[]) {
    const day = dayOf(now())
    together(() => {
      expire.run(dayOf(now() - KEPT_DAYS * DAY))
      for (const { stage, ms, ended } of stages) {
        const step = Math.round(Math.min(ms, LONGEST) / STEP)
        add.run(day, client, device, route, stage, ended, step)
      }
    })
  }
  /** `statuses`: how the other files stood beside the first, each one once,
   * however many files had it. */
  function recordResume(
    { mode, first, reason, opened }: Resume,
    statuses: readonly string[],
  ) {
    const day = dayOf(now())
    const old = dayOf(now() - KEPT_DAYS * DAY)
    together(() => {
      expireResumes.run(old)
      expireCopies.run(old)
      addResume.run(day, mode, first, reason, opened)
      for (const status of statuses) addCopy.run(day, mode, status)
    })
  }
  function recordConversion(said: Conversion) {
    const { mode, copy, wait, ended, upTo } = said
    together(() => {
      db.prepare('DELETE FROM conversion_counts WHERE day <= ?').run(
        dayOf(now() - KEPT_DAYS * DAY),
      )
      db.prepare(
        `INSERT INTO conversion_counts VALUES (?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT DO UPDATE SET count = count + 1`,
      ).run(dayOf(now()), mode, copy, wait, ended, upTo)
    })
  }
  /** The plays and each stage's median between two UTC days, both included. */
  function report(from = '0000-00-00', to = '9999-99-99') {
    const rows = db
      .prepare(
        `SELECT client, device, route, stage, ended, step, SUM(count) AS count
         FROM stage_counts WHERE day BETWEEN ? AND ?
         GROUP BY client, device, route, stage, ended, step
         ORDER BY client, device, route, stage, ended DESC, step`,
      )
      .all(from, to) as Counted[]
    const stages = measured(rows)
    const resumes = db
      .prepare(
        `SELECT mode, first, reason, opened, SUM(count) AS count
         FROM resume_counts WHERE day BETWEEN ? AND ?
         GROUP BY mode, first, reason, opened`,
      )
      .all(from, to) as (Resume & { count: number })[]
    const copies = db
      .prepare(
        `SELECT mode, status, SUM(count) AS count
         FROM copy_counts WHERE day BETWEEN ? AND ? GROUP BY mode, status`,
      )
      .all(from, to) as (Copies & { count: number })[]
    const conversions = db
      .prepare(
        `SELECT mode, copy, wait, ended, up_to AS upTo, SUM(count) AS count
         FROM conversion_counts WHERE day BETWEEN ? AND ?
         GROUP BY mode, copy, wait, ended, up_to`,
      )
      .all(from, to) as (Conversion & { count: number })[]
    return { plays: playsOf(stages), stages, resumes, copies, conversions }
  }
  return {
    record,
    recordResume,
    recordConversion,
    report,
    close: () => db.close(),
  }
}

type Stages = ReturnType<typeof playbackStages>
let kept: Stages | undefined

/** The server's counts. */
export const serverStages = () =>
  (kept ??= playbackStages(process.env.FILMES_PLAYBACK_STAGES))

/** Closes the server's counts, to be opened again on the next use: for
 * tests. */
export function closeServerStages() {
  kept?.close()
  kept = undefined
}

/** Counts, or says why not: measuring never fails a play. */
function counting(run: (stages: Stages) => void) {
  try {
    run(serverStages())
  } catch (error) {
    console.warn('playback stages: not counted:', (error as Error).message)
  }
}
const keep = (labels: Labels, stages: Stage[]) =>
  counting((kept) => kept.record(labels, stages))

/** Counts one automatic resume on a TV, with a line in the log (#4962). */
export function keepResume(resume: Resume, statuses: readonly string[]) {
  counting((kept) => kept.recordResume(resume, statuses))
  const { mode, first, reason, opened } = resume
  console.log(
    `resume: ${mode} first=${first} reason=${reason} opened=${opened}` +
      ` copies=${statuses.join(',') || 'none'}`,
  )
}

/** Counts one conversion on a TV (#4758). */
export const keepConversion = (conversion: Conversion) =>
  counting((kept) => kept.recordConversion(conversion))

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null
const oneOf = (list: readonly string[], value: unknown) =>
  typeof value === 'string' && list.includes(value) ? value : undefined

/** Who reports a play, and by which route it came; none outside the fixed
 * categories. */
function labelsOf(body: Record<string, unknown>): Labels | undefined {
  const { context } = body
  const client = oneOf(PLAY_CLIENTS, body.client)
  const device = record(context) && oneOf(DEVICE_CLASSES, context.device)
  const route = oneOf(PLAY_ROUTES, body.route)
  return client && device && route ? { client, device, route } : undefined
}

const duration = (ms: unknown): ms is number =>
  typeof ms === 'number' && Number.isFinite(ms) && ms >= 0

/** The stages a play says, a single one of them its end; none when a time is no
 * time. What it says besides is dropped. */
function timesOf(said: Record<string, unknown>): Stage[] | undefined {
  const [end, another] = ends.filter((stage) => said[stage] !== undefined)
  if (!end || another) return undefined
  const ended = PLAY_ENDS[end]
  const times = PLAY_STAGES.filter((stage) => said[stage] !== undefined)
  if (!times.every((stage) => duration(said[stage]))) return undefined
  return times.map((stage) => ({ stage, ms: said[stage] as number, ended }))
}

/** What a play says of a film that had started, or none. */
function troubleOf(said: Record<string, unknown>): Stage[] | undefined {
  const [stage, another] = Object.keys(said)
  if (!oneOf(PLAY_TROUBLES, stage) || another) return undefined
  const ms = said[stage!]
  return duration(ms) ? [{ stage: stage!, ms, ended: 'ok' }] : undefined
}

/** Counts a player's report of one play, from the tap to its end, or of what
 * happened after it began; false when the body is none. */
export function recordPlay(body: unknown) {
  if (!record(body) || !record(body.stages)) return false
  const labels = labelsOf(body)
  const stages = timesOf(body.stages) ?? troubleOf(body.stages)
  if (!labels || !stages) return false
  keep(labels, stages)
  return true
}

// Only the reply carries this request's evidence. No identifier enters the
// anonymous counters, addon caches or logs.
type Discovery = NonNullable<ReturnType<typeof discoveryOf>>
type ReportedProvider = NonNullable<Discovery['providers']>[number]
export type ProviderCounts = {
  -readonly [K in keyof ReportedProvider]: ReportedProvider[K]
}
export type Loss =
  | 'unreachable'
  | 'cap'
  | 'link'
  | 'blocked'
  | 'expected'
  | 'manual'
  | 'failedFile'
  | 'position'
  | 'recording'
  | 'unplayable'
  | 'audio'
  | 'resolution'
  | 'passed'
  | 'quality'
  | 'lastHeight'

type Evaluation = Partial<Record<Loss, number>> & {
  round: number
  ineligible: number
  asked?: number
  attempted: number
  missedInspection: number
  nativeUhd?: number
  unknownUhd?: number
  upscaledUhd?: number
  wrongLanguage: number
}
type Row = ProviderCounts & { evaluation?: Evaluation }
type Evidence = {
  round: number
  candidates: WeakMap<object, Evaluation[]>
  attempted: WeakSet<object>
  language: WeakSet<object>
  totals: Record<string, number>
  providers: Row[]
  current: Map<string, Row>
}
const discovery = new AsyncLocalStorage<Evidence>()

// An early reply has already frozen the provider rows when a late call fails.
export function logListingFailure(
  reason: 'addon_throttled' | 'addon_unavailable' | 'timeout' | 'unexpected',
) {
  console.warn('Discovery failed', reason)
}

/** Only the ordinal goes into the report. A mapped search gets its own rows. */
export function observeListing(names: string[], rows: ProviderCounts[]) {
  const evidence = discovery.getStore()
  if (!evidence) return
  const providers = new Map<string, ProviderCounts>()
  for (const [index, row] of rows.entries()) {
    if (evidence.providers.length >= 32) {
      observed('omittedProviders', rows.length - index)
      break
    }
    const snapshot = { ...row }
    const name = names[index]
    if (name !== undefined) providers.set(name, snapshot)
    evidence.providers.push(snapshot)
  }
  // A concurrent listing may finish while the chosen file is opening.
  return () => {
    evidence.current = providers
  }
}

/** Bind evidence to the final ranked objects. Late work cannot move to a
 * subsequent listing. A merged file credits each contributing slot once. */
export function observeEvaluation(
  losses: ReadonlyMap<{ addons: string[] }, Loss>,
  files: readonly Stream[],
  asked: boolean | undefined,
) {
  const evidence = discovery.getStore()
  if (!evidence) return
  const round = ++evidence.round
  for (const [name, row] of evidence.current) {
    if (row.state !== 'answered' && row.state !== 'empty') continue
    const counts: Evaluation = {
      round,
      ineligible: 0,
      attempted: 0,
      missedInspection: 0,
      wrongLanguage: 0,
    }
    row.evaluation = counts
    for (const [file, reason] of losses) {
      if (!file.addons.includes(name)) continue
      counts.ineligible++
      counts[reason] = (counts[reason] ?? 0) + 1
    }
    for (const file of files) {
      if (!file.addons.includes(name)) continue
      if (file === files[0] && asked !== undefined) counts.asked = Number(asked)
      const origin = uhdOriginOf(file)
      if (origin) {
        const field = `${origin}Uhd` as const
        counts[field] = (counts[field] ?? 0) + 1
      }
      const rows = evidence.candidates.get(file) ?? []
      rows.push(counts)
      evidence.candidates.set(file, rows)
    }
  }
}

export function observeCandidate(
  file: object,
  field: 'attempted' | 'missedInspection' | 'wrongLanguage',
) {
  const evidence = discovery.getStore()
  const rows = evidence?.candidates.get(file)
  if (!evidence || !rows) return
  const seen = field === 'attempted' ? evidence.attempted : evidence.language
  if (seen.has(file)) return
  seen.add(file)
  for (const row of rows) row[field]++
}

export function observeFiles(
  stage: 'eligible' | 'selected',
  files: readonly { addons: string[] }[],
) {
  const evidence = discovery.getStore()
  if (!evidence) return
  for (const [name, row] of evidence.current) {
    if (row.state !== 'answered' && row.state !== 'empty') continue
    row[stage] = files.filter((file) => file.addons.includes(name)).length
    if (stage === 'eligible') row.selected = 0
  }
}

/** A completed track lookup, including cache hits. A known track list
 * establishes neither the language heard nor playback. */
export function inspected<T>(tracks: T) {
  if (tracks) observed('inspected')
  return tracks
}

export function observed(
  field: Exclude<keyof Discovery, 'providers'>,
  count = 1,
) {
  const current = discovery.getStore()?.totals
  if (current) current[field] = (current[field] ?? 0) + Math.round(count)
}

/** Takes each stage of a resolver call as it ends. */
const resolving = new AsyncLocalStorage<(stage: Stage) => void>()

/** `run`, its time kept as `stage` of the resolver call it is part of; outside
 * one, just `run`. What throws failed, and so did what `worked` refuses. */
export async function timed<A>(
  stage: string,
  run: () => Promise<A>,
  worked: (done: A) => boolean = () => true,
): Promise<A> {
  const ends = resolving.getStore()
  if (!ends) return run()
  const began = performance.now()
  let ended: Ended = 'failed'
  try {
    const done = await run()
    if (worked(done)) ended = 'ok'
    return done
  } finally {
    const ms = performance.now() - began
    ends({ stage, ms, ended })
    if (stage === 'resolver' || stage === 'resolver-next')
      observed('resolveMs', ms)
    if (stage === 'lists') observed('listWaitMs', ms)
    if (stage === 'debrid-open') observed('openMs', ms)
    if (stage === 'debrid-list') observed('inventoryMs', ms)
    if (stage === 'converter-check') observed('converterMs', ms)
    if (stage === 'direct-links') observed('directMs', ms)
  }
}

/** Whether the call starts a play, not one more file of it, nor the rest of
 * its list (#3239). */
const starts = (body: Record<string, unknown>) => {
  const { from, manual, failedFiles, list, step } = body
  return (
    !from &&
    manual !== true &&
    !(list === true && step === true) &&
    !(Array.isArray(failedFiles) && failedFiles.length > 0)
  )
}

const said = ({ stage, ms, ended }: Stage) =>
  `${stage} ${Math.round(ms)}ms${ended === 'ok' ? '' : ' failed'}`

// ASCII only. Leave room for the other headers in an 8 KiB response buffer.
function discoveryHeader({ totals, providers }: Evidence) {
  const encode = () =>
    JSON.stringify({
      ...totals,
      providers: providers.length ? providers : undefined,
    })
  let header = encode()
  while (header.length > 7168 && providers.length) {
    providers.pop()
    totals.omittedProviders = (totals.omittedProviders ?? 0) + 1
    header = encode()
  }
  return header
}

/** `run`, one resolver call, with the time of each stage in it counted and in
 * one log line. An addon the answer did not wait for (#3239) is counted, and
 * has a line, when it ends. A call its client gave up on says nothing. */
export async function timeResolver(
  body: Record<string, unknown>,
  route: 'debrid' | 'torrent' | 'list',
  signal: AbortSignal | undefined,
  run: () => Promise<Response>,
  worked = (reply: Response) => reply.status === 200,
) {
  const stages: Stage[] = []
  let ends = (stage: Stage) => void stages.push(stage)
  const whole = starts(body) ? 'resolver' : 'resolver-next'
  const evidence: Evidence = {
    totals: {},
    providers: [],
    current: new Map(),
    round: 0,
    candidates: new WeakMap(),
    attempted: new WeakSet(),
    language: new WeakSet(),
  }
  const answer = await resolving.run(
    (stage) => ends(stage),
    () => discovery.run(evidence, () => timed(whole, run, worked)),
  )
  if (signal?.aborted) {
    ends = () => {}
    return answer
  }
  if (answer.status !== 401 && answer.status !== 403)
    answer.headers.set('Finder-Discovery', discoveryHeader(evidence))
  const context = record(body.context) ? body.context : {}
  const labels = {
    client: body.browser === true || body.motor === true ? 'site' : 'app',
    device: oneOf(DEVICE_CLASSES, context.device) ?? 'unknown',
    route,
  }
  const { client, device } = labels
  const line = `resolver: ${client} ${device} ${route}: `
  keep(labels, stages)
  console.log(line + stages.map(said).join(', '))
  ends = (stage) => {
    keep(labels, [stage])
    console.log(line + said(stage) + ' late')
  }
  return answer
}
