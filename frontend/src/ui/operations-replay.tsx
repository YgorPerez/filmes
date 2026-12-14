import { AppLink } from '#/ui/app-link'
import { useEffect, useState } from 'react'
import type { SessionsReplay } from '@filmes/engine'
import type { ReplayAnswer, ReplayJob } from '#/platform/operations'
import { OPERATIONS } from './operations.copy'
import { ActionPost, Alert, Section } from './operations-parts'

const COPY = OPERATIONS.replay

/** The three averages, one line each. */
function Summary({ replay }: { replay: SessionsReplay }) {
  const { summary } = replay
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-xl gap-y-xs text-meta tabular-nums">
      <dt className="font-bold">{COPY.summary}</dt>
      <dd>{COPY.sessions(summary.sessions)}</dd>
      <dt>{COPY.refused}</dt>
      <dd>{COPY.number(summary.refusedTop5)}</dd>
      <dt>{COPY.votes}</dt>
      <dd>{COPY.votesOf(summary.meanVotesTop5)}</dd>
      <dt>{COPY.old}</dt>
      <dd>{COPY.percent(summary.before1970Top5)}</dd>
    </dl>
  )
}

/** One row per Session, oldest first. */
function Sessions({ replay }: { replay: SessionsReplay }) {
  return (
    <div
      role="region"
      aria-label={COPY.table}
      tabIndex={0}
      className="max-h-[60vh] overflow-auto rounded-field border border-rule"
    >
      <table className="w-max min-w-full text-left text-meta tabular-nums">
        <thead className="sticky top-0 bg-surface-2 font-display font-bold">
          <tr>
            {[COPY.session, COPY.refused, COPY.votes, COPY.old].map((name) => (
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
              <td className="px-md py-xs">{COPY.votesOf(s.meanVotesTop5)}</td>
              <td className="px-md py-xs">{COPY.percent(s.before1970Top5)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** How often the page asks for the replay while it runs. */
const POLL_MS = 2000

function Running({ job }: { job: Extract<ReplayJob, { state: 'running' }> }) {
  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-sm rounded-field bg-surface-2 p-lg"
    >
      <p className="font-semibold">{COPY.running}</p>
      <div className="flex flex-wrap items-center justify-between gap-sm text-meta text-ink-2">
        <p>{COPY.startedBy(job.by, job.startedAt)}</p>
        <AppLink
          href="/operacoes#repetir"
          className="inline-flex min-h-touch items-center text-ink underline underline-offset-3"
        >
          {COPY.refresh}
        </AppLink>
      </div>
    </div>
  )
}

function Result({ replay }: { replay: ReplayAnswer }) {
  if ('error' in replay) return <Alert>{COPY.failed}</Alert>
  return (
    <>
      <Summary replay={replay} />
      {replay.sessions.length === 0 ? (
        <p className="text-meta text-ink-2">{COPY.none}</p>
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
  pollMs = POLL_MS,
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
    <Section id="repetir" title={COPY.title} lead={COPY.lead}>
      {job.state === 'running' ? (
        <Running job={job} />
      ) : (
        <ActionPost
          action="repetir"
          {...(job.state === 'done' && { label: COPY.again })}
        />
      )}
      {job.state === 'done' && (
        <>
          <p className="text-meta text-ink-2">
            {COPY.done(job.by, job.finishedAt)}
          </p>
          <Result replay={job.result} />
        </>
      )}
    </Section>
  )
}
