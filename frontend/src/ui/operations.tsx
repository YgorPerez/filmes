import { AppLink } from './ds/button'
import { useState, useEffect, useRef, type ReactNode } from 'react'
import type {
  EvaluationReport,
  EvaluationJob,
  EvaluationPanel,
  EvaluationSummary,
  GridBest,
  PreviousMeasure,
  ReplayAnswer,
  ReplayJob,
  OperationsPage,
} from '#/platform/operations'
import {
  parseReport,
  tidyReport,
  weightsToml,
  type ReportBlock,
  OPERATIONS,
  jobKey,
} from './evaluation-report'
import { buttonClass } from './ds/button-class'
import { InlineIcon } from './ds/icons'
import {
  Disclosure,
  ActionPost,
  Alert,
  Detail,
  Section,
} from './operations-parts'
import type {
  NotificationRun,
  PushStatus,
  SessionsReplay,
} from '@filmes/engine'
import type { OperationsNotice, OperationsRefusal } from '#/content/operations'
import { Screen } from './ds/screen'
import { YOU_BACK } from './navigation'
import { ConsultSection } from './operations-console'

const OPERATIONS_REPORT_COPY = OPERATIONS.evaluation

/** The section whose YAML is today's weights, shown and copied as the
 * TOML of `config/weights.toml`. */
const WEIGHTS_SECTION = 'Pesos'

/** The section whose YAML holds every measure of the grid's best sets:
 * the page keeps its sentence and leaves the YAML to the file. */
const GRID_SECTION = 'Grade de pesos'

/** A button that puts `text` on the clipboard and says it did; where the
 * browser refuses, it says to select the text by hand. */
export function CopyButton({
  text,
  label,
  name,
}: {
  text: string
  label: string
  /** The accessible name, when the label alone is ambiguous on the page. */
  name?: string
}) {
  const [state, setState] = useState<'ready' | 'copied' | 'manual'>('ready')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('manual')
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-sm">
      <button
        type="button"
        onClick={copy}
        aria-label={name}
        className={buttonClass({
          variant: 'secondary',
          className: 'whitespace-nowrap',
        })}
      >
        <InlineIcon name="copy" className="size-4" />
        {label}
      </button>
      <span role="status" className="text-meta text-ink-2 empty:hidden">
        {state === 'copied' && OPERATIONS.copied}
        {state === 'manual' && OPERATIONS.copyManual}
      </span>
    </span>
  )
}

/** A block's key: its kind and how it begins (no two blocks of a section
 * begin alike). */
const blockKey = (block: ReportBlock) => {
  switch (block.kind) {
    case 'table':
      return `table:${block.head.join('|')}`
    case 'list':
      return `list:${block.items[0] ?? ''}`
    default:
      return `${block.kind}:${block.text.slice(0, 60)}`
  }
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' }

/** A report table: a grid at 640px and up; on the phone, where its columns
 * do not fit, each row stacks as "column: value" lines under its name, so
 * the last column (the calibration's "Sobe?") is never past the edge, and
 * a cell with no Notas leaves the stack. */
const REPORT_TABLE = [
  'w-full text-meta tabular-nums',
  '[&_td]:px-sm [&_td]:py-xs [&_th]:px-sm [&_th]:py-xs',
  'max-sm:block max-sm:[&_tbody]:block max-sm:[&_thead]:sr-only',
  'max-sm:[&_tr]:block max-sm:[&_tr]:py-xs max-sm:[&_th]:block max-sm:[&_th]:px-0',
  'max-sm:[&_td]:flex max-sm:[&_td]:justify-between max-sm:[&_td]:gap-md max-sm:[&_td]:px-0 max-sm:[&_td]:py-2xs max-sm:[&_td]:text-right',
  'max-sm:[&_td]:before:text-left max-sm:[&_td]:before:text-ink-2 max-sm:[&_td]:before:content-[attr(data-label)]',
].join(' ')

function Block({ block, weights }: { block: ReportBlock; weights: boolean }) {
  switch (block.kind) {
    case 'table':
      return (
        <div className="scrollbar-pointer overflow-x-auto">
          <table className={REPORT_TABLE}>
            <thead>
              <tr className="border-b border-rule font-display">
                {block.head.map((cell, i) => (
                  <th
                    key={cell}
                    scope="col"
                    className={`whitespace-nowrap ${ALIGN[block.align[i] ?? 'left']}`}
                  >
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row.join('|')} className="border-b border-rule">
                  {row.map((cell, i) =>
                    i === 0 ? (
                      <th
                        key={block.head[i] ?? cell}
                        scope="row"
                        className="text-left whitespace-nowrap"
                      >
                        {cell}
                      </th>
                    ) : i === row.length - 1 &&
                      row.length < block.head.length ? (
                      // A row with nothing measured: one line that says why.
                      <td
                        key="empty"
                        colSpan={block.head.length - i}
                        className="text-left text-ink-2 max-sm:block! max-sm:text-left!"
                      >
                        {cell}
                      </td>
                    ) : (
                      <td
                        key={block.head[i] ?? cell}
                        data-label={block.head[i]}
                        className={`sm:whitespace-nowrap ${ALIGN[block.align[i] ?? 'left']} ${cell === OPERATIONS_REPORT_COPY.noRatingsCell ? 'text-ink-2 max-sm:hidden!' : ''}`}
                      >
                        {cell}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'code': {
      const toml = weights ? weightsToml(block.text) : null
      return (
        <div className="flex flex-col gap-sm">
          {toml && (
            <CopyButton text={toml} label={OPERATIONS_REPORT_COPY.copyToml} />
          )}
          <pre
            className={`max-h-[50vh] overflow-auto rounded-field bg-surface-2 p-md font-mono text-meta ${toml ? '' : 'wrap-anywhere whitespace-pre-wrap'}`}
          >
            {toml ?? block.text}
          </pre>
        </div>
      )
    }
    case 'list':
      return (
        <ul className="list-disc space-y-xs pl-xl text-meta">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )
    case 'paragraph':
      return <p className="text-meta text-pretty">{block.text}</p>
  }
}

/** The latest report: its day, a download of the file, and each section
 * in a fold of its own, all closed: the summary above is the answer, the
 * report the reference. */
export function Report({ report }: { report: EvaluationReport | null }) {
  if (report === null)
    return (
      <p className="text-meta text-ink-2">{OPERATIONS_REPORT_COPY.noReport}</p>
    )
  const sections = tidyReport(parseReport(report.text), report.names)
  const file = `/operacoes/relatorio.md?data=${report.date}`
  return (
    <div className="flex flex-col gap-md border-t border-rule pt-xl">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <h3 className="font-display text-step-title">
          {OPERATIONS_REPORT_COPY.report(report.date)}
        </h3>
        <AppLink
          href={file}
          download
          className={buttonClass({ variant: 'quiet' })}
        >
          {OPERATIONS_REPORT_COPY.download}
        </AppLink>
      </div>
      {sections.map((section) => (
        <Disclosure key={section.title} summary={section.title}>
          <div className="flex flex-col gap-md">
            {section.blocks
              .filter(
                (block) =>
                  section.title !== GRID_SECTION || block.kind !== 'code',
              )
              .map((block) => (
                <Block
                  key={blockKey(block)}
                  block={block}
                  weights={section.title === WEIGHTS_SECTION}
                />
              ))}
            {section.title === GRID_SECTION && (
              <p className="text-meta">
                {OPERATIONS_REPORT_COPY.gridFile}{' '}
                <AppLink
                  href={file}
                  download
                  className="underline underline-offset-3"
                >
                  {OPERATIONS_REPORT_COPY.download}
                </AppLink>
              </p>
            )}
          </div>
        </Disclosure>
      ))}
    </div>
  )
}

const COPY = OPERATIONS.evaluation

/** How often the page asks for the progress while a run goes on. */
const POLL_MS = 1000

/** Fewer Pessoas than this, and the measure moves a lot between runs. */
const SMALL_SAMPLE = 10

/** The warning the engine gives without the MovieLens files, which the
 * MovieLens row says itself. */
const NO_MOVIELENS = /ml-32m/

/** A ref for what takes the focus when a run this page watched ends
 * (`settled`): the progress that had it is gone, and without this the
 * focus falls back to the page's body, the next Tab back at the top. It
 * moves only from the body: a focus the admin put elsewhere stays. */
function useSettledFocus<T extends HTMLElement>(settled: boolean) {
  const target = useRef<T>(null)
  useEffect(() => {
    const active = document.activeElement
    if (settled && (active === null || active === document.body))
      target.current?.focus()
  }, [settled])
  return target
}

function Running({
  job,
  focus,
}: {
  job: Extract<EvaluationJob, { state: 'running' }>
  focus: boolean
}) {
  // Just after Avaliar the page lands here: the status takes the focus, so
  // a screen reader says it and the keyboard goes on from it.
  const status = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focus) status.current?.focus()
  }, [focus])
  return (
    <div className="flex flex-col gap-sm rounded-field bg-surface-2 p-lg">
      <div
        ref={status}
        tabIndex={-1}
        aria-live="polite"
        className="flex justify-between gap-lg font-semibold"
      >
        <p>{job.message || COPY.running}</p>
        <p className="tabular-nums">{Math.floor(job.progress)}%</p>
      </div>
      <progress
        aria-label={COPY.progress}
        max={100}
        value={job.progress}
        className="h-2.5 w-full appearance-none overflow-hidden rounded-pill bg-surface [&::-moz-progress-bar]:bg-ink [&::-webkit-progress-bar]:bg-surface [&::-webkit-progress-value]:bg-ink"
      />
      <div className="flex flex-wrap items-center justify-between gap-sm text-meta text-ink-2">
        <p>{COPY.startedBy(job.by, job.startedAt, job.grid)}</p>
        <AppLink
          href="/operacoes#avaliar"
          className="inline-flex min-h-touch items-center text-ink underline underline-offset-3"
        >
          {COPY.refresh}
        </AppLink>
      </div>
    </div>
  )
}

const TABLE =
  'w-full text-left text-meta tabular-nums [&_td]:py-xs [&_td]:pr-md [&_th]:py-xs [&_th]:pr-md'

const CAPTION = 'pb-xs text-left font-display text-label text-ink-2 uppercase'

function Measures({ result }: { result: EvaluationSummary }) {
  const noMovielens = result.warnings.some((w) => NO_MOVIELENS.test(w))
  const samples = [
    [COPY.people, result.offline.people, COPY.noSample],
    [
      COPY.movielens,
      result.offline.movielens,
      noMovielens ? COPY.noMovielens : COPY.noSample,
    ],
  ] as const
  return (
    <div className="flex flex-col gap-xs">
      <table className={TABLE}>
        <caption className={CAPTION}>{COPY.measures}</caption>
        <thead>
          <tr className="border-b border-rule font-display">
            <th scope="col">{COPY.sample}</th>
            <th scope="col">{COPY.count}</th>
            <th scope="col">{COPY.recall}</th>
            <th scope="col">{COPY.coverage}</th>
          </tr>
        </thead>
        <tbody>
          {samples.map(([name, m, empty]) => (
            <tr key={name} className="border-b border-rule">
              <th scope="row">{name}</th>
              <td>{m.people}</td>
              {m.people === 0 ? (
                <td colSpan={2} className="text-ink-2">
                  {empty}
                </td>
              ) : (
                <>
                  <td>{OPERATIONS.percent(m.recall50)}</td>
                  <td>{OPERATIONS.percent(m.coverageTop5)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-meta text-ink-2">{COPY.legend}</p>
    </div>
  )
}

/** One of the grid's best sets. `gain`: it measured better than today's
 * weights, the only case where copying its weights is worth it. One tag at
 * most: "atual", "sem ganho", or "empate" between sets that gain. */
function BestRow({
  entry,
  rank,
  gain,
}: {
  entry: GridBest
  rank: number
  gain: boolean
}) {
  const current = entry.changes.length === 0
  const noGain = !current && !gain
  // A tie says something only among the sets that beat today's weights:
  // today's ties only with sets that do not, which "sem ganho" says.
  const tie = gain && entry.tie
  return (
    <tr className="border-b border-rule align-top">
      <th scope="row" className="whitespace-nowrap">
        {COPY.bestRow(rank)}
      </th>
      <td className="min-w-[16ch]">
        <span className="flex flex-col items-start gap-2xs">
          {current ? (
            <span className="text-ink-2">{COPY.current}</span>
          ) : (
            entry.changes.map((change) => (
              <span key={`${change.section}.${change.key}`}>
                {COPY.change(change)}
              </span>
            ))
          )}
          {(current || tie || noGain) && (
            <span className="flex flex-wrap gap-xs">
              {current && <Tag>{COPY.currentTag}</Tag>}
              {tie && <Tag>{COPY.tie}</Tag>}
              {noGain && <Tag>{COPY.noGain}</Tag>}
            </span>
          )}
          {gain && (
            <CopyButton
              text={COPY.toml(entry.changes)}
              label={COPY.copyWeights}
              name={COPY.copyWeightsOf(rank)}
            />
          )}
        </span>
      </td>
      <td>{OPERATIONS.percent(entry.recall50)}</td>
      <td>{OPERATIONS.percent(entry.coverageTop5)}</td>
    </tr>
  )
}

/** A word in a pill, after a row's name: "atual", "empate". */
function Tag({ children }: { children: string }) {
  return (
    <span className="rounded-pill border border-rule px-sm font-display text-label text-ink-2 uppercase">
      {children}
    </span>
  )
}

/** The grid's best sets, under the line that says whether any beats
 * today's weights. The engine orders them by Recall@50, then coverage, then
 * fewest changes, so with today's weights among them (no change), only the
 * rows above it measured better. */
function Best({
  best,
  combinations,
}: {
  best: GridBest[]
  combinations: number | null
}) {
  const current = best.findIndex((entry) => entry.changes.length === 0)
  return (
    <div className="flex flex-col gap-xs">
      <p className="font-semibold text-pretty">
        {COPY.gridVerdict(combinations, current, best.length)}
      </p>
      <div className="scrollbar-pointer overflow-x-auto">
        <table className={TABLE}>
          <caption className={CAPTION}>{COPY.best}</caption>
          <thead>
            <tr className="border-b border-rule font-display">
              <th scope="col" aria-label={COPY.rank} />
              <th scope="col">{COPY.changes}</th>
              <th scope="col">{COPY.recall}</th>
              <th scope="col">{COPY.coverage}</th>
            </tr>
          </thead>
          <tbody>
            {best.map((entry, i) => (
              <BestRow
                key={COPY.bestRow(i + 1)}
                entry={entry}
                rank={i + 1}
                gain={current < 0 || i < current}
              />
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-meta text-ink-2">{COPY.bestHint}</p>
    </div>
  )
}

/** What the run says, first: how much the list gets right, the change
 * since the report before, and whether to trust it. */
function Verdict({
  result,
  previous,
  settled,
}: {
  result: EvaluationSummary
  previous: PreviousMeasure | null
  settled: boolean
}) {
  const line = useSettledFocus<HTMLParagraphElement>(settled)
  const { people } = result.offline
  const delta =
    previous && people.recall50 !== null && previous.date !== result.date
      ? COPY.delta(people.recall50, previous.recall50, previous.date)
      : null
  return (
    <div className="flex flex-col gap-xs">
      <p
        ref={line}
        tabIndex={-1}
        className="font-display text-step-title text-pretty"
      >
        {COPY.verdict(people.recall50, people.people)}
        {delta && <span className="text-ink-2"> {delta}</span>}
      </p>
      <p className="text-meta text-ink-2">{COPY.priority(result.priority)}</p>
      {people.people < SMALL_SAMPLE && (
        <p className="flex items-start gap-sm text-meta">
          <InlineIcon name="alert" className="mt-px size-[16px] shrink-0" />
          {COPY.smallSample}
        </p>
      )}
    </div>
  )
}

function Done({
  job,
  previous,
  settled,
}: {
  job: Extract<EvaluationJob, { state: 'done' }>
  previous: PreviousMeasure | null
  settled: boolean
}) {
  const { result } = job
  const warnings = result.warnings.filter((w) => !NO_MOVIELENS.test(w))
  return (
    <div className="flex flex-col gap-xl">
      <p role="status" className="text-meta text-ink-2">
        {COPY.done(job.finishedAt)}
      </p>
      <Verdict result={result} previous={previous} settled={settled} />
      <div className="grid gap-2xl sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:items-start">
        <Measures result={result} />
        <div className="flex flex-col">
          <h3 className={CAPTION}>{COPY.onlineTitle}</h3>
          <p className="text-meta">
            {COPY.online(result.online.sessions, result.online.rateTop5)}
          </p>
        </div>
      </div>
      {warnings.length > 0 && (
        <ul className="list-disc space-y-xs pl-2xl text-meta text-ink-2">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      {result.best && (
        <Best best={result.best} combinations={result.combinations} />
      )}
    </div>
  )
}

/** Why the run stopped. Like the verdict, it takes the focus when the
 * page watched the run end. */
function Failed({
  job,
  settled,
}: {
  job: Extract<EvaluationJob, { state: 'failed' }>
  settled: boolean
}) {
  const box = useSettledFocus<HTMLDivElement>(settled)
  return (
    <div ref={box} tabIndex={-1}>
      <Alert>
        {COPY.failed}
        <Detail>
          <code>{job.error.code}</code> ({job.error.message})
        </Detail>
      </Alert>
    </div>
  )
}

function Job({
  job,
  previous,
  focus,
  settled,
}: {
  job: EvaluationJob
  previous: PreviousMeasure | null
  focus: boolean
  settled: boolean
}) {
  switch (job.state) {
    case 'running':
      return <Running job={job} focus={focus} />
    case 'done':
      return <Done job={job} previous={previous} settled={settled} />
    case 'failed':
      return <Failed job={job} settled={settled} />
    default:
      return null
  }
}

function RunForm() {
  return (
    <ActionPost
      action="avaliar"
      className="flex flex-wrap items-center gap-xl border-t border-rule pt-xl"
      submitClassName="sm:ml-auto"
    >
      <label className="flex min-h-touch cursor-pointer items-center gap-md">
        {/* Drawn, not the browser's: the native box looks disabled in the
            dark theme. A 2px ring, and an ink fill with the check when on. */}
        <span className="relative grid size-5 shrink-0 place-items-center">
          <input
            type="checkbox"
            name="grade"
            value="sim"
            aria-labelledby="avaliar-pesos"
            aria-describedby="avaliar-pesos-ajuda"
            className="peer size-5 cursor-pointer appearance-none rounded-note border-2 border-ink-2 bg-surface checked:border-ink checked:bg-ink"
          />
          <InlineIcon
            name="check"
            className="pointer-events-none absolute size-4 text-surface opacity-0 peer-checked:opacity-100"
          />
        </span>
        <span>
          <span id="avaliar-pesos" className="block font-semibold">
            {COPY.grid}
          </span>
          <span id="avaliar-pesos-ajuda" className="block text-meta text-ink-2">
            {COPY.gridHint}
          </span>
        </span>
      </label>
    </ActionPost>
  )
}

/** Why `evaluate` cannot run: no folder set, or one it cannot read. */
function FolderAlert({ folder }: { folder: EvaluationPanel['folder'] }) {
  if (folder === 'unset')
    return (
      <Alert>
        {OPERATIONS.refusals['sem-pasta']}
        <Detail>
          <code>{COPY.folderSetting}</code>
        </Detail>
      </Alert>
    )
  return folder === 'unavailable' ? <Alert>{COPY.unavailable}</Alert> : null
}

/** `evaluate` with its live progress: while a run goes on, the panel asks
 * `read` again every `pollMs`; it stops when the run ends. Without
 * JavaScript, "Atualizar" reloads the page. `started`: the page came back
 * from Avaliar, and the progress takes the focus; when a run the page
 * watched ends, the verdict (or why it stopped) takes it. */
export function EvaluationSection({
  initial,
  read,
  pollMs = POLL_MS,
  started = false,
}: {
  initial: EvaluationPanel
  read: () => Promise<EvaluationPanel>
  pollMs?: number
  started?: boolean
}) {
  // `settled`: a run this page watched has ended. The page asks only while
  // a run goes on, so an answer with no run going on is its end.
  const [{ panel, settled }, setState] = useState({
    panel: initial,
    settled: false,
  })
  const running = panel.job.state === 'running'
  // Each answer is a new job object, so the next ask follows it.
  const { job } = panel
  useEffect(() => {
    if (job.state !== 'running') return undefined
    let live = true
    const timer = setTimeout(() => {
      void read().then((next) => {
        if (live)
          setState({ panel: next, settled: next.job.state !== 'running' })
      })
    }, pollMs)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [job, read, pollMs])

  return (
    <Section id="avaliar" title={COPY.title} lead={COPY.lead}>
      <FolderAlert folder={panel.folder} />
      <Job
        job={panel.job}
        previous={panel.previous}
        focus={started}
        settled={settled}
      />
      {panel.folder === 'ready' && !running && (
        <>
          <Report report={panel.report} />
          <RunForm />
        </>
      )}
    </Section>
  )
}

const OPERATIONS_NOTIFICATIONS_COPY = OPERATIONS.notifications

/** The daily Avisos (#584): the last run, when it went and how many it
 * sent, dropped and failed; null before the first. */
function NotificationsSection({ run }: { run: NotificationRun | null }) {
  return (
    <Section
      id="avisos"
      title={OPERATIONS_NOTIFICATIONS_COPY.title}
      lead={OPERATIONS_NOTIFICATIONS_COPY.lead}
    >
      {run === null ? (
        <p className="text-meta text-ink-2">
          {OPERATIONS_NOTIFICATIONS_COPY.never}
        </p>
      ) : run.finished_at === null ? (
        <Alert>
          {OPERATIONS_NOTIFICATIONS_COPY.unfinished(run.started_at)}
        </Alert>
      ) : (
        <div className="flex flex-col gap-2xs">
          <p className="text-meta text-ink-2">
            {OPERATIONS_NOTIFICATIONS_COPY.last(run.started_at)}
          </p>
          <p
            className={`tabular-nums ${run.failed > 0 ? 'font-semibold' : ''}`}
          >
            {OPERATIONS_NOTIFICATIONS_COPY.counts(
              run.sent,
              run.dropped,
              run.failed,
            )}
          </p>
        </div>
      )}
    </Section>
  )
}

const OPERATIONS_PUSH_COPY = OPERATIONS.push

/** The commits waiting, newest first, by their subjects: the engine's
 * operation as it ran ("pessoa criar Lia"), so in code type. */
function Queued({ status }: { status: PushStatus }) {
  return (
    <ul className="list-disc space-y-2xs pl-xl text-meta">
      {status.queued.map((subject) => (
        <li key={subject} className="wrap-anywhere">
          <code className="font-mono">{subject}</code>
        </li>
      ))}
    </ul>
  )
}

/** The queue: in a word while it is fine; while pushes fail, the run of
 * failures with when it began, what to do, the commits waiting, git's last
 * error on demand and a push now. After a push now (`retried`), the queue
 * line is the status that says how it went. A last error with no failure
 * means the queue itself could not be read. */
function PushQueue({
  status,
  retried,
}: {
  status: PushStatus
  retried: boolean
}) {
  const failing = status.failures > 0
  const listed = failing && status.queued.length > 0
  return (
    <>
      {failing && <Failing status={status} />}
      <QueueLine status={status} retried={retried} />
      {listed && <Queued status={status} />}
      {failing && <p>{OPERATIONS_PUSH_COPY.nextStep}</p>}
      {status.lastError && (
        <Disclosure summary={OPERATIONS_PUSH_COPY.lastError}>
          <pre className="text-meta break-words whitespace-pre-wrap">
            {status.lastError}
          </pre>
        </Disclosure>
      )}
      {(status.pending > 0 || failing) && (
        <ActionPost action="enviar" primary={failing} />
      )}
    </>
  )
}

/** The run of failures and when it began. */
function Failing({ status }: { status: PushStatus }) {
  return (
    <Alert>
      <strong className="font-semibold">{OPERATIONS_PUSH_COPY.failing}</strong>
      <Detail>
        {OPERATIONS_PUSH_COPY.failures(status.failures)}{' '}
        {status.failingSince && OPERATIONS_PUSH_COPY.since(status.failingSince)}
      </Detail>
    </Alert>
  )
}

/** The queue in a line, or that it could not be read. */
function QueueLine({
  status,
  retried,
}: {
  status: PushStatus
  retried: boolean
}) {
  const failing = status.failures > 0
  if (!failing && status.lastError !== null)
    return <Alert>{OPERATIONS_PUSH_COPY.unavailable}</Alert>
  const fine = status.pending === 0 && !failing
  const listed = failing && status.queued.length > 0
  const queue = fine
    ? OPERATIONS_PUSH_COPY.upToDate(status.lastPushedAt)
    : listed
      ? OPERATIONS_PUSH_COPY.pendingList(status.pending, status.queued.length)
      : OPERATIONS_PUSH_COPY.pending(status.pending)
  return (
    <p
      role={retried ? 'status' : undefined}
      className={
        failing
          ? 'font-semibold tabular-nums'
          : 'text-meta text-ink-2 tabular-nums'
      }
    >
      {queue}
    </p>
  )
}

/** The push of filmes-dados (#121). `status` is null when the engine
 * cannot run here. */
function PushSection({
  status,
  retried,
}: {
  status: PushStatus | null
  retried: boolean
}) {
  return (
    <Section
      id="envio"
      title={OPERATIONS_PUSH_COPY.title}
      lead={OPERATIONS_PUSH_COPY.lead}
    >
      {status === null ? (
        <Alert>{OPERATIONS_PUSH_COPY.unavailable}</Alert>
      ) : status.enabled ? (
        <PushQueue status={status} retried={retried} />
      ) : (
        <p className="text-meta text-ink-2">
          {OPERATIONS_PUSH_COPY.off}
          <Detail>
            <code>{OPERATIONS_PUSH_COPY.remoteSetting}</code>
          </Detail>
        </p>
      )}
    </Section>
  )
}

const OPERATIONS_REPLAY_COPY = OPERATIONS.replay

/** The three averages, one line each. */
function Summary({ replay }: { replay: SessionsReplay }) {
  const { summary } = replay
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-xl gap-y-xs text-meta tabular-nums">
      <dt className="font-bold">{OPERATIONS_REPLAY_COPY.summary}</dt>
      <dd>{OPERATIONS_REPLAY_COPY.sessions(summary.sessions)}</dd>
      <dt>{OPERATIONS_REPLAY_COPY.refused}</dt>
      <dd>{OPERATIONS_REPLAY_COPY.number(summary.refusedTop5)}</dd>
      <dt>{OPERATIONS_REPLAY_COPY.votes}</dt>
      <dd>{OPERATIONS_REPLAY_COPY.votesOf(summary.meanVotesTop5)}</dd>
      <dt>{OPERATIONS_REPLAY_COPY.old}</dt>
      <dd>{OPERATIONS_REPLAY_COPY.percent(summary.before1970Top5)}</dd>
    </dl>
  )
}

/** One row per Session, oldest first. */
function Sessions({ replay }: { replay: SessionsReplay }) {
  return (
    <div
      role="region"
      aria-label={OPERATIONS_REPLAY_COPY.table}
      tabIndex={0}
      className="max-h-[60vh] overflow-auto rounded-field border border-rule"
    >
      <table className="w-max min-w-full text-left text-meta tabular-nums">
        <thead className="sticky top-0 bg-surface-2 font-display font-bold">
          <tr>
            {[
              OPERATIONS_REPLAY_COPY.session,
              OPERATIONS_REPLAY_COPY.refused,
              OPERATIONS_REPLAY_COPY.votes,
              OPERATIONS_REPLAY_COPY.old,
            ].map((name) => (
              <th key={name} scope="col" className="px-md py-xs">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {replay.sessions.map((s) => (
            <tr key={s.session} className="border-t border-rule">
              <th scope="row" className="px-md py-xs font-normal">
                <code className="font-mono">{s.session}</code>
              </th>
              <td className="px-md py-xs">{s.refusedTop5}</td>
              <td className="px-md py-xs">
                {OPERATIONS_REPLAY_COPY.votesOf(s.meanVotesTop5)}
              </td>
              <td className="px-md py-xs">
                {OPERATIONS_REPLAY_COPY.percent(s.before1970Top5)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** How often the page asks for the replay while it runs. */
const OPERATIONS_REPLAY_POLL_MS = 2000

function OperationsReplayRunning({
  job,
}: {
  job: Extract<ReplayJob, { state: 'running' }>
}) {
  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-sm rounded-field bg-surface-2 p-lg"
    >
      <p className="font-semibold">{OPERATIONS_REPLAY_COPY.running}</p>
      <div className="flex flex-wrap items-center justify-between gap-sm text-meta text-ink-2">
        <p>{OPERATIONS_REPLAY_COPY.startedBy(job.by, job.startedAt)}</p>
        <AppLink
          href="/operacoes#repetir"
          className="inline-flex min-h-touch items-center text-ink underline underline-offset-3"
        >
          {OPERATIONS_REPLAY_COPY.refresh}
        </AppLink>
      </div>
    </div>
  )
}

function Result({ replay }: { replay: ReplayAnswer }) {
  if ('error' in replay) return <Alert>{OPERATIONS_REPLAY_COPY.failed}</Alert>
  return (
    <>
      <Summary replay={replay} />
      {replay.sessions.length === 0 ? (
        <p className="text-meta text-ink-2">{OPERATIONS_REPLAY_COPY.none}</p>
      ) : (
        <Sessions replay={replay} />
      )}
    </>
  )
}

/** The replay of the Sessions (#553), which runs in the admin worker
 * (#1032): a button that starts it (it writes nothing), the run while it
 * goes (the page asks again on its own; without JavaScript, a reload
 * shows it) and, after, the averages and each Session. */
export function ReplaySection({
  initial,
  read,
  pollMs = OPERATIONS_REPLAY_POLL_MS,
}: {
  initial: ReplayJob
  read: () => Promise<ReplayJob>
  pollMs?: number
}) {
  const [job, setJob] = useState(initial)
  useEffect(() => {
    if (job.state !== 'running') return undefined
    let live = true
    const timer = setTimeout(() => {
      void read().then((next) => {
        if (live) setJob(next)
      })
    }, pollMs)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [job, read, pollMs])

  return (
    <Section
      id="repetir"
      title={OPERATIONS_REPLAY_COPY.title}
      lead={OPERATIONS_REPLAY_COPY.lead}
    >
      {job.state === 'running' ? (
        <OperationsReplayRunning job={job} />
      ) : (
        <ActionPost
          action="repetir"
          {...(job.state === 'done' && { label: OPERATIONS_REPLAY_COPY.again })}
        />
      )}
      {job.state === 'done' && (
        <>
          <p className="text-meta text-ink-2">
            {OPERATIONS_REPLAY_COPY.done(job.by, job.finishedAt)}
          </p>
          <Result replay={job.result} />
        </>
      )}
    </Section>
  )
}

/** `/operacoes`, for an admin: the push of filmes-dados, the daily Avisos,
 * `evaluate` with its progress, the console and the replay of the Sessions. While pushes fail, the push comes first,
 * across the column: it is what needs doing. */
export function Operations({
  page,
  notice,
  refusal,
  readEvaluation,
  readReplay,
  children,
}: {
  page: OperationsPage
  notice?: OperationsNotice
  refusal?: OperationsRefusal
  readEvaluation: () => Promise<EvaluationPanel>
  readReplay: () => Promise<ReplayJob>
  /** What other screens add at the foot: the Denúncias (#604). */
  children?: ReactNode
}) {
  const showRefusal =
    refusal && (refusal !== 'sem-pasta' || page.evaluation.folder !== 'unset')
  const failing = (page.push?.failures ?? 0) > 0
  const push = <PushSection status={page.push} retried={notice === 'enviado'} />
  return (
    <Screen title={OPERATIONS.title} back={YOU_BACK} wide>
      {showRefusal && <Alert>{OPERATIONS.refusals[refusal]}</Alert>}
      {failing && push}
      <div
        className={`grid grid-cols-1 gap-3xl ${failing ? '' : 'min-[900px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] min-[900px]:items-start'}`}
      >
        <ConsultSection
          answer={page.consult}
          schema={page.schema}
          quiet={failing}
        />
        <div className="flex flex-col gap-3xl min-[900px]:sticky min-[900px]:top-xl">
          {/* Beside a long console, the push stays in view. */}
          {!failing && push}
          <NotificationsSection run={page.notifications} />
        </div>
      </div>
      <EvaluationSection
        key={jobKey(page.evaluation.job)}
        initial={page.evaluation}
        read={readEvaluation}
        started={notice === 'avaliando'}
      />
      <ReplaySection
        key={`replay-${page.replay.state === 'idle' ? 'idle' : page.replay.startedAt}`}
        initial={page.replay}
        read={readReplay}
      />
      {children}
    </Screen>
  )
}
