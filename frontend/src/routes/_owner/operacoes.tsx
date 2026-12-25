import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  consultSql,
  isOperationsNotice,
  isOperationsRefusal,
} from '#/content/operations'
import { readEvaluationPanel, readReplayJob } from '#/content/operations-page'
import { readFlagsQueue } from '#/content/owner'
import { moderationSearch } from '#/content/moderation-search'
import { FailuresSection } from '#/ui/failure-report-screen'
import { FlagsQueue, Operations } from '#/ui/operations'
import { PlaybackSection } from '#/ui/operations-playback'
import { SpeedSection } from '#/ui/operations-speed'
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
    const {
      readFailures,
      readOperationsPage,
      readPageSpeeds,
      readPlaybackHouseholds,
    } = await import('#/content/operations-page')
    const [page, flags, households, failures, speeds] = await Promise.all([
      readOperationsPage({ data: deps }),
      readFlagsQueue(),
      readPlaybackHouseholds(),
      readFailures(),
      readPageSpeeds(),
    ])
    return { page, flags, households, failures, speeds }
  },
  component: OperationsPage,
})

function OperationsPage() {
  const search = Route.useSearch()
  const { page, flags, households, failures, speeds } = Route.useLoaderData()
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
      <FailuresSection failures={failures} />
      <SpeedSection speeds={speeds} />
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
