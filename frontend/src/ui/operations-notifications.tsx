import type { NotificationRun } from '@filmes/engine'
import { OPERATIONS } from './operations.copy'
import { Alert, Section } from './operations-parts'

const COPY = OPERATIONS.notifications

/** The daily Avisos (#584): the last run, when it went and how many it
 * sent, dropped and failed; null before the first. */
export function NotificationsSection({ run }: { run: NotificationRun | null }) {
  return (
    <Section id="avisos" title={COPY.title} lead={COPY.lead}>
      {run === null ? (
        <p className="text-meta text-ink-2">{COPY.never}</p>
      ) : run.finished_at === null ? (
        <Alert>{COPY.unfinished(run.started_at)}</Alert>
      ) : (
        <div className="flex flex-col gap-2xs">
          <p className="text-meta text-ink-2">{COPY.last(run.started_at)}</p>
          <p
            className={`tabular-nums ${run.failed > 0 ? 'font-semibold' : ''}`}
          >
            {COPY.counts(run.sent, run.dropped, run.failed)}
          </p>
        </div>
      )}
    </Section>
  )
}
