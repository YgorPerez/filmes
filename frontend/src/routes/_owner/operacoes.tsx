import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  readEvaluationPanel,
  readOperationsPage,
  readReplayJob,
  readFailureReports,
  readPlaybackHouseholds,
  consultSql,
  isOperationsNotice,
  isOperationsRefusal,
} from '#/content/operations'
import { readFlagsQueue } from '#/content/owner'
import { moderationSearch } from '#/content/person-action'
import { FlagsQueue, Operations } from '#/ui/operations'
import { FailureReportsSection } from '#/ui/failure-reports'
import { PlaybackSection } from '#/ui/operations-playback'
import { ModerationStatus } from '#/ui/profile'

// Only an admin Dono: for anyone else the page does not exist. The server
// functions refuse a non-admin on their own.
export const Route = createFileRoute('/_owner/operacoes')({
  validateSearch: (search) => ({
    sql: consultSql(search.sql),
    feito: isOperationsNotice(search.feito) ? search.feito : undefined,
    erro: isOperationsRefusal(search.erro) ? search.erro : undefined,
    // The answers to the Denúncias (#604).
    ...moderationSearch(search),
  }),
  loaderDeps: ({ search }) => ({ sql: search.sql }),
  beforeLoad: ({ context }) => {
    if (!context.owner.admin) throw notFound()
  },
  // A post loads the page again itself, once (`useMutationSubmit`), the shell's
  // strip of a failing push with it.
  loader: async ({ deps }) => {
    const [page, flags, households, reports] = await Promise.all([
      readOperationsPage({ data: deps }),
      readFlagsQueue(),
      readPlaybackHouseholds(),
      readFailureReports(),
    ])
    return { page, flags, households, reports }
  },
  component: OperationsPage,
})

function OperationsPage() {
  const search = Route.useSearch()
  const { page, flags, households, reports } = Route.useLoaderData()
  const { feito } = search
  return (
    <Operations
      page={page}
      notice={search.feito}
      refusal={search.erro}
      readEvaluation={readEvaluationPanel}
      readReplay={readReplayJob}
    >
      <ModerationStatus
        notice={search.moderacao}
        refusal={search['moderacao-erro']}
      />
      <FailureReportsSection reports={reports} />
      <FlagsQueue flags={flags} />
      <PlaybackSection
        households={households}
        notice={
          feito === 'liberada' || feito === 'bloqueada' ? feito : undefined
        }
      />
    </Operations>
  )
}
