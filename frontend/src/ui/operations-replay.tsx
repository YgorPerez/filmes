import type { SessionsReplay } from '@filmes/engine'
import type { ReplayAnswer } from '#/platform/operations'
import { OPERATIONS } from './operations.copy'
import { Alert, Section, Submit } from './operations-parts'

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

/** The replay of the Sessions (#553): a button that asks for it by the
 * query (`repetir=sim`, it writes nothing) and, after, the averages and
 * each Session. */
export function ReplaySection({ replay }: { replay: ReplayAnswer | null }) {
  return (
    <Section id="repetir" title={COPY.title} lead={COPY.lead}>
      <form method="get" action="/operacoes#repetir">
        <input type="hidden" name="repetir" value="sim" />
        <Submit variant="option">{COPY.run}</Submit>
      </form>
      {replay !== null && 'error' in replay && <Alert>{COPY.failed}</Alert>}
      {replay !== null && !('error' in replay) && (
        <>
          <Summary replay={replay} />
          {replay.sessions.length === 0 ? (
            <p className="text-meta text-ink-2">{COPY.none}</p>
          ) : (
            <Sessions replay={replay} />
          )}
        </>
      )}
    </Section>
  )
}
