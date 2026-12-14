import {
  type Mutation,
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
  failureOf,
} from './form-post'
// Operações (map #72, W7), only for a Pessoa with `admin: true`: the push
// of filmes-dados (#121's status, and a push now), the last run of the
// daily Avisos (#584), `evaluate` with its live
// progress and its report (#103), the replay of the Sessions (#553) and the
// read-only SQL console (`consult`, #102). The forms post to
// `/operacoes/acao`; the console is a GET of the page, and the report
// downloads from `/operacoes/relatorio.md`. `evaluate` and the replay run in
// the admin worker (#1032): the post starts the run and the page shows it
// running, then its result. Server only.

import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  checkDatabase,
  consult,
  consultSchema,
  evaluate,
  evaluationsFolder,
  lastNotificationRun,
  progressTo,
  pushAlertStatus,
  pushNow,
  pushStatus,
  readPeople,
  replaySessions,
  storeAnswers,
  type ConsultResult,
  type ConsultValue,
  type Engine,
  type ErrorCode,
  type Evaluation,
  type EvaluationProgress,
  type Measures,
  type NotificationRun,
  type OnlineMeasures,
  type AdminJobs,
  type Outcome,
  type PushStatus,
  type SchemaTable,
  type SessionsReplay,
} from '@filmes/engine'
import { type OperationsRefusal } from '#/content/operations-search'
import { appAdminJobs, appEngine, logEngineError } from './engine'

/** What Operações needs of the logged-in Dono (`platform/owners.ts`'s
 * Owner): who she is, and whether admin. */
export type Operator = { name: string; admin: boolean }

/** The console shows this many rows at most; the count says how many the
 * query gave. */
export const CONSULT_ROWS = 200

/** A column or a cell of the console's table, with a key for the page
 * (two columns may share a name). */
export type ConsultCell = { key: string; value: ConsultValue }

/** What the console answers: the table, or why not (the engine's code). */
export type ConsultAnswer =
  | {
      sql: string
      columns: { key: string; name: string }[]
      rows: { key: string; cells: ConsultCell[] }[]
      /** Rows the query gave, before the cut. */
      total: number
      /** The cut: at most this many rows show. */
      limit: number
    }
  | { sql: string; error: { code: string; message: string } }

/** One weight a combination of the grid sets apart from `weights.toml`:
 * its section and key there, today's value and the combination's. */
export type WeightChange = {
  section: string
  key: string
  from: number | null
  to: number
}

/** One of the grid's best weight sets: its measures, what it changes from
 * today's weights (none: it is today's), and whether another of the best
 * measured the same. */
export type GridBest = {
  recall50: number | null
  coverageTop5: number | null
  changes: WeightChange[]
  tie: boolean
}

/** The measures of a finished `evaluate`, as the page shows them. */
export type EvaluationSummary = {
  date: string
  offline: { people: Measures; movielens: Measures }
  online: OnlineMeasures
  priority: 'online' | 'offline'
  warnings: string[]
  /** The grid's three best weight sets, when it ran. */
  best: GridBest[] | null
  /** How many weight sets the grid tried, when it ran. */
  combinations: number | null
  /** The report's file name in the evaluations folder. */
  file: string
}

type JobStart = { by: string; grid: boolean; startedAt: string }

/** The process's `evaluate`: none yet, running, or how the last one
 * ended. */
export type EvaluationJob =
  | { state: 'idle' }
  | (JobStart & { state: 'running'; progress: number; message: string })
  | (JobStart & {
      state: 'done'
      finishedAt: string
      result: EvaluationSummary
    })
  | (JobStart & {
      state: 'failed'
      finishedAt: string
      error: { code: string; message: string }
    })

/** The latest report in the evaluations folder, with each Pessoa's name
 * by her slug, which is how the report names her. */
export type EvaluationReport = {
  date: string
  text: string
  names: Readonly<Record<string, string>>
}

/** The report before the latest: its day and the Pessoas' Recall@50, for
 * the change since. */
export type PreviousMeasure = { date: string; recall50: number }

/** The evaluation's part of the page: whether a folder is set for the
 * reports (`FILMES_AVALIACOES` has no default), the run, the report. */
export type EvaluationPanel = {
  folder: 'ready' | 'unset' | 'unavailable'
  job: EvaluationJob
  report: EvaluationReport | null
  previous: PreviousMeasure | null
}

/** The replay of the Sessions (#553), or why the engine could not. */
export type ReplayAnswer =
  | SessionsReplay
  | { error: { code: string; message: string } }

/** The process's replay of the Sessions: none yet, running, or how the
 * last one ended (its result, or the engine's error). */
export type ReplayJob =
  | { state: 'idle' }
  | { state: 'running'; by: string; startedAt: string }
  | {
      state: 'done'
      by: string
      startedAt: string
      finishedAt: string
      result: ReplayAnswer
    }

/** What `/operacoes` shows; `push` is null when the engine cannot run
 * here. */
export type OperationsPage = {
  push: PushStatus | null
  evaluation: EvaluationPanel
  consult: ConsultAnswer | null
  replay: ReplayJob
  /** The tables and views the console can read; null when the engine
   * cannot say. */
  schema: SchemaTable[] | null
  /** The daily Avisos' last run (#584); null before the first, or when the
   * engine cannot say. */
  notifications: NotificationRun | null
}

/** What the screen needs from the engine. */
export interface Operations {
  consult(sql: string): Promise<Outcome<ConsultResult>>
  schema(): Promise<Outcome<readonly SchemaTable[]>>
  pushStatus(): Promise<Outcome<PushStatus>>
  pushAlertStatus?(): Promise<Outcome<PushStatus>>
  /** Every Pessoa's slug and name. */
  people(): Promise<Outcome<readonly { slug: string; name: string }[]>>
  push(): Promise<Outcome<PushStatus>>
  notificationRun(): Promise<Outcome<NotificationRun | null>>
  evaluationsFolder(): Promise<Outcome<string>>
  replaySessions(): Promise<Outcome<SessionsReplay>>
  evaluate(
    grid: boolean,
    listen: (event: EvaluationProgress) => void,
  ): Promise<Outcome<Evaluation>>
}

const failed = (code: ErrorCode, message: string): Outcome<never> => ({
  exitCode: 1,
  output: { error: { code, message } },
})

/** The heavy reads on `engine` itself, on its event loop: for a test. */
const onEngine = (
  engine: Engine,
): Pick<AdminJobs, 'evaluate' | 'replaySessions'> => ({
  replaySessions: () => engine.run(replaySessions),
  evaluate: (grid, listen) =>
    engine.run(
      evaluate({ grid, ...(listen && { onProgress: progressTo(listen) }) }),
    ),
})

/** The screen's operations on `engine`, with `evaluate` and the replay in
 * `jobs` (the app's admin worker, #1032). `evaluate` reads the live
 * database: it is in WAL mode (#125), so writes go on while it measures. */
export function operationsFromEngine(
  engine: Engine,
  jobs: Pick<AdminJobs, 'evaluate' | 'replaySessions'> = onEngine(engine),
): Operations {
  return {
    consult: (sql) => engine.run(consult(sql)),
    schema: () => engine.run(consultSchema),
    pushStatus: () => engine.run(pushStatus),
    pushAlertStatus: () => engine.run(pushAlertStatus),
    people: () => engine.run(readPeople),
    push: () => engine.run(pushNow),
    notificationRun: () => engine.run(lastNotificationRun),
    evaluationsFolder: () => engine.run(evaluationsFolder),
    replaySessions: () => jobs.replaySessions(),
    evaluate: (grid, listen) => jobs.evaluate(grid, listen),
  }
}

const number = (value: unknown): number | null =>
  typeof value === 'number' ? value : null

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const camelCase = (name: string) =>
  name.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())

const snakeCase = (name: string) =>
  name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** Today's value of `key` in a grid `section` (`path.weight`), from the
 * output's weights, whose keys are camelCased at every level. */
const currentValue = (
  weights: unknown,
  section: string,
  key: string,
): number | null =>
  number(
    record(
      section
        .split('.')
        .reduce<unknown>((at, part) => record(at)[camelCase(part)], weights),
    )[key],
  )

/** What one of the best sets changes from today's weights, by the TOML's
 * section and key. */
function changesOf(entry: unknown, weights: unknown): WeightChange[] {
  return Object.entries(record(record(entry).weights)).flatMap(
    ([section, values]) =>
      Object.entries(record(values)).flatMap(([key, value]) => {
        const to = number(value)
        const from = currentValue(weights, section, key)
        return to === null || to === from
          ? []
          : [{ section, key: snakeCase(key), from, to }]
      }),
  )
}

/** The grid's best entries, from the report's loose shape. */
function bestOf(
  grid: Evaluation['grid'],
  weights: unknown,
): EvaluationSummary['best'] {
  if (!grid || !Array.isArray(grid.best)) return null
  const best = grid.best.map((entry) => {
    const e = record(entry)
    return {
      recall50: number(e.recall50),
      coverageTop5: number(e.coverageTop5),
      changes: changesOf(entry, weights),
    }
  })
  return best.map((entry, i) => ({
    ...entry,
    tie: best.some(
      (other, j) =>
        j !== i &&
        other.recall50 === entry.recall50 &&
        other.coverageTop5 === entry.coverageTop5,
    ),
  }))
}

const summaryOf = (evaluation: Evaluation): EvaluationSummary => ({
  date: evaluation.date,
  offline: evaluation.offline,
  online: evaluation.online,
  priority: evaluation.priority,
  warnings: [...evaluation.warnings],
  best: bestOf(evaluation.grid, evaluation.weights),
  combinations: evaluation.grid?.combinations ?? null,
  file: basename(evaluation.file),
})

const REPORT_NAME = /^\d{4}-\d{2}-\d{2}\.md$/

/** The dated reports in `folder`, oldest first; none without the folder. */
function reportNames(folder: string): string[] {
  try {
    return readdirSync(folder)
      .filter((name) => REPORT_NAME.test(name))
      .sort()
  } catch {
    return []
  }
}

type ReportFile = Omit<EvaluationReport, 'names'>

const reportOf = (folder: string, name: string): ReportFile => ({
  date: name.slice(0, -'.md'.length),
  text: readFileSync(join(folder, name), 'utf8'),
})

/** The newest dated report in `folder`, or null (no folder, no report). */
export function latestReport(folder: string): ReportFile | null {
  const name = reportNames(folder).at(-1)
  return name === undefined ? null : reportOf(folder, name)
}

/** The Pessoas' row of a report's Offline table: "| Pessoas | 4 | 80.0%". */
const PEOPLE_RECALL = /^\| Pessoas \| \d+ \| (\d+(?:\.\d+)?)%/m

/** The report before the newest, with the Pessoas' Recall@50 it gave; null
 * without one, or when it has no such measure. */
export function previousMeasure(folder: string): PreviousMeasure | null {
  const name = reportNames(folder).at(-2)
  if (name === undefined) return null
  const { date, text } = reportOf(folder, name)
  const match = PEOPLE_RECALL.exec(text)
  return match ? { date, recall50: Number(match[1]) / 100 } : null
}

/** One `evaluate` at a time per process, with its progress kept for the
 * page to read while it runs. */
export class EvaluationRuns {
  #job: EvaluationJob = { state: 'idle' }
  readonly #operations: Operations
  readonly #now: () => Date

  constructor(operations: Operations, now: () => Date = () => new Date()) {
    this.#operations = operations
    this.#now = now
  }

  get current(): EvaluationJob {
    return this.#job
  }

  /** Starts a run for `by` (the admin's name): the promise ends with it.
   * `busy` while another one runs. */
  start(by: string, grid: boolean): Promise<void> | 'busy' {
    if (this.#job.state === 'running') return 'busy'
    const start: JobStart = {
      by,
      grid,
      startedAt: this.#now().toISOString(),
    }
    this.#job = { ...start, state: 'running', progress: 0, message: '' }
    return this.#operations
      .evaluate(grid, ({ progress, message }) => {
        this.#job = { ...start, state: 'running', progress, message }
      })
      .catch((error: unknown) =>
        failed(
          'internal',
          error instanceof Error ? error.message : String(error),
        ),
      )
      .then((outcome) => {
        const finishedAt = this.#now().toISOString()
        if (outcome.exitCode === 0)
          this.#job = {
            ...start,
            state: 'done',
            finishedAt,
            result: summaryOf(outcome.output),
          }
        else {
          logEngineError(outcome)
          this.#job = {
            ...start,
            state: 'failed',
            finishedAt,
            error: outcome.output.error,
          }
        }
      })
  }
}

/** The replay of the Sessions, or the engine's error (a throw too). */
async function replayAnswer(operations: Operations): Promise<ReplayAnswer> {
  const outcome = await operations
    .replaySessions()
    .catch((error: unknown) =>
      failed(
        'internal',
        error instanceof Error ? error.message : String(error),
      ),
    )
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return { error: outcome.output.error }
}

/** The replay of the Sessions, one at a time per process, with its last
 * result kept for the page to show until the next one. */
export class ReplayRuns {
  #job: ReplayJob = { state: 'idle' }
  #running: Promise<void> = Promise.resolve()
  readonly #operations: Operations
  readonly #now: () => Date

  constructor(operations: Operations, now: () => Date = () => new Date()) {
    this.#operations = operations
    this.#now = now
  }

  get current(): ReplayJob {
    return this.#job
  }

  /** Starts a replay for `by` (the admin's name): the promise ends with
   * it. While one runs, the asking joins it: nothing new starts. */
  start(by: string): Promise<void> {
    if (this.#job.state === 'running') return this.#running
    const started = { by, startedAt: this.#now().toISOString() }
    this.#job = { ...started, state: 'running' }
    this.#running = replayAnswer(this.#operations).then((result) => {
      this.#job = {
        ...started,
        state: 'done',
        finishedAt: this.#now().toISOString(),
        result,
      }
    })
    return this.#running
  }
}

/** The page's runs: `evaluate` and the replay of the Sessions. */
export type Runs = { evaluation: EvaluationRuns; replay: ReplayRuns }

/** Each Pessoa's name by her slug; none when the engine cannot say (the
 * report then keeps the slugs). */
async function peopleNames(
  operations: Operations,
): Promise<Record<string, string>> {
  const people = await operations.people()
  if (people.exitCode !== 0) {
    logEngineError(people)
    return {}
  }
  return Object.fromEntries(people.output.map((p) => [p.slug, p.name]))
}

/** The evaluation's part of the page, read again while a run goes on. */
export async function evaluationPanel(
  operations: Operations,
  runs: EvaluationRuns,
): Promise<EvaluationPanel> {
  const job = runs.current
  const folder = await operations.evaluationsFolder()
  if (folder.exitCode === 0) {
    const report = latestReport(folder.output)
    return {
      folder: 'ready',
      job,
      report: report && { ...report, names: await peopleNames(operations) },
      previous: previousMeasure(folder.output),
    }
  }
  if (folder.output.error.code === 'missing_config')
    return { folder: 'unset', job, report: null, previous: null }
  logEngineError(folder)
  return { folder: 'unavailable', job, report: null, previous: null }
}

/** The console's answer to `sql`: the first `CONSULT_ROWS` rows, or the
 * engine's refusal. */
export async function consultAnswer(
  operations: Operations,
  sql: string,
): Promise<ConsultAnswer> {
  const outcome = await operations.consult(sql)
  if (outcome.exitCode === 0) {
    const { columns, rows } = outcome.output
    return {
      sql,
      columns: columns.map((name, c) => ({ key: `c${c}`, name })),
      rows: rows.slice(0, CONSULT_ROWS).map((row, r) => ({
        key: `r${r}`,
        cells: row.map((value, c) => ({ key: `c${c}`, value })),
      })),
      total: rows.length,
      limit: CONSULT_ROWS,
    }
  }
  const { code } = outcome.output.error
  if (code !== 'read_only' && code !== 'invalid_sql') logEngineError(outcome)
  return { sql, error: outcome.output.error }
}

/** What `/operacoes` shows, with the console's answer when `sql` came. */
export async function operationsPage(
  operations: Operations,
  runs: Runs,
  sql: string | undefined,
): Promise<OperationsPage> {
  const status = await operations.pushStatus()
  if (status.exitCode !== 0) logEngineError(status)
  const schema = await operations.schema()
  if (schema.exitCode !== 0) logEngineError(schema)
  const notifications = await operations.notificationRun()
  if (notifications.exitCode !== 0) logEngineError(notifications)
  return {
    push: status.exitCode === 0 ? status.output : null,
    evaluation: await evaluationPanel(operations, runs.evaluation),
    consult: sql === undefined ? null : await consultAnswer(operations, sql),
    replay: runs.replay.current,
    schema: schema.exitCode === 0 ? [...schema.output] : null,
    notifications: notifications.exitCode === 0 ? notifications.output : null,
  }
}

/** The banner every Dono page shows an admin while pushes keep failing;
 * null for anyone else, or while they work. */
export async function pushAlert(
  owner: Pick<Operator, 'admin'>,
  operations: Operations,
): Promise<PushStatus | null> {
  if (!owner.admin) return null
  const status = await (operations.pushAlertStatus
    ? operations.pushAlertStatus()
    : operations.pushStatus())
  if (status.exitCode !== 0 || !status.output.alert) return null
  if (operations.pushAlertStatus && status.output.queued.length === 0) {
    const full = await operations.pushStatus()
    if (full.exitCode === 0) return full.output
  }
  return status.output
}

const back = (query: string) => destination(`/operacoes?${query}`)

async function evaluateAction(
  operations: Operations,
  runs: EvaluationRuns,
  by: string,
  grid: boolean,
): Promise<Result> {
  const folder = await operations.evaluationsFolder()
  if (folder.exitCode !== 0) {
    if (folder.output.error.code === 'missing_config')
      return refused('sem-pasta')
    logEngineError(folder)
    return refused(failureOf(folder))
  }
  // The run goes on after the answer; the page follows its progress.
  const run = runs.start(by, grid)
  // To the panel, where the progress shows (on the phone it is far down).
  return run === 'busy'
    ? refused('em-andamento')
    : back('feito=avaliando#avaliar')
}

const refused = (refusal: OperationsRefusal) => back(`erro=${refusal}`)

type OperationRequest = Pick<Mutation, 'http' | 'headers'> & {
  action: ReturnType<typeof import('#/content/operations-mutations').operation>
}

/** Start a job or push now, only for an admin on this site. */
export async function operationsAction(
  request: OperationRequest,
  owner: Operator | null,
  operations: Operations,
  runs: Runs,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  if (!poster.admin) return rejected('Só para admin', 403)
  const { action } = request
  if (!action) return refused('pedido')
  if (action.kind === 'evaluate')
    return evaluateAction(operations, runs.evaluation, poster.name, action.grid)
  if (action.kind === 'replay') {
    // The replay goes on after the answer; the page shows it running.
    void runs.replay.start(poster.name)
    return back('feito=repetindo#repetir')
  }
  const pushed = await operations.push()
  if (pushed.exitCode !== 0) {
    logEngineError(pushed)
    return refused(failureOf(pushed))
  }
  return back('feito=enviado')
}

/** `GET /operacoes/relatorio.md?data=<day>`: a report as the engine wrote
 * it, to keep. Only an admin Dono; a day with no report is a 404. */
export async function reportDownload(
  request: Request,
  owner: Operator | null,
  operations: Operations,
): Promise<Response> {
  if (!owner)
    return new Response(null, {
      status: 303,
      headers: { Location: '/entrar', 'Cache-Control': 'no-store' },
    })
  if (!owner.admin) return new Response('Só para admin', { status: 403 })
  const name = `${new URL(request.url).searchParams.get('data') ?? ''}.md`
  const folder = await operations.evaluationsFolder()
  if (folder.exitCode !== 0 || !reportNames(folder.output).includes(name))
    return new Response('Relatório não encontrado', { status: 404 })
  return new Response(readFileSync(join(folder.output, name)), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="avaliacao-${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

// --- the app's -----------------------------------------------------------------

const appOperations = () => operationsFromEngine(appEngine(), appAdminJobs())

let runs: Runs | undefined
/** The process's runs, each one at a time. */
const appRuns = (): Runs => {
  if (runs) return runs
  const operations = appOperations()
  runs = {
    evaluation: new EvaluationRuns(operations),
    replay: new ReplayRuns(operations),
  }
  return runs
}

/** `/operacoes` for the app. */
export const appOperationsPage = (sql: string | undefined) =>
  operationsPage(appOperations(), appRuns(), sql)

/** The evaluation's progress for the app. */
export const appEvaluationPanel = () =>
  evaluationPanel(appOperations(), appRuns().evaluation)

/** The replay's state for the app, which the page reads again while it
 * runs. */
export const appReplayJob = (): ReplayJob => appRuns().replay.current

/** The push banner for the logged-in Dono. */
export const appPushAlert = (owner: Operator) =>
  pushAlert(owner, appOperations())

/** The report's download for the app. */
export const serveReportDownload = async (request: Request) =>
  reportDownload(request, (await identity(request)).owner, appOperations())

/** The form's route for the app: the logged-in Dono, the process's engine. */
export const serveOperationsAction = async (request: OperationRequest) => {
  const { owner, origin } = await identity(request.http)
  return operationsAction(request, owner, appOperations(), appRuns(), origin)
}

// --- `/saude` -----------------------------------------------------------------

// `GET /saude` (#258): whether this app can serve from the database it was
// given. The deploy's swap probes it on the new container before Nginx moves
// over (`scripts/deploy-plan.ts`), so code whose schema does not match the
// live database never goes live. It also reads the store (`storeAnswers`):
// an unreadable users.sqlite or filmes-dados is `sem-dados`, so a container
// that cannot reach the user data never goes live either (#483), and
// `check-live.ts` asks it from outside. Says one word, nothing about the
// server.

/** The word for each state; anything else the engine refused is `falha`. */
const WORDS: Readonly<Record<string, string>> = {
  outdated_database: 'banco-desatualizado',
  missing_database: 'sem-banco',
}

export async function health(engine: Engine): Promise<Response> {
  const outcome = await engine.run(checkDatabase)
  const store = outcome.exitCode === 0 ? await engine.run(storeAnswers) : null
  const word =
    outcome.exitCode !== 0
      ? (WORDS[outcome.output.error.code] ?? 'falha')
      : store?.exitCode === 0
        ? 'ok'
        : 'sem-dados'
  return new Response(`${word}\n`, {
    status: word === 'ok' ? 200 : 503,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/** `/saude` for the app: the process's engine. */
export const serveHealth = () => health(appEngine())
