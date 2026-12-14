import type { ReactNode } from 'react'
import type {
  OperationsNotice,
  OperationsRefusal,
} from '#/content/operations-search'
import type {
  EvaluationPanel,
  OperationsPage,
  ReplayJob,
} from '#/platform/operations'
import { Screen } from './ds/screen'
import { YOU_BACK } from './tab-landings.copy'
import { jobKey } from './evaluation-job'
import { ConsultSection } from './operations-console'
import { EvaluationSection } from './operations-evaluation'
import { OPERATIONS } from './operations.copy'
import { NotificationsSection } from './operations-notifications'
import { Alert } from './operations-parts'
import { PushSection } from './operations-push'
import { ReplaySection } from './operations-replay'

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
