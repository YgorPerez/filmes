import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  readEvaluationPanel,
  readOperationsPage,
  readReplayJob,
  consultSql,
  isOperationsNotice,
  isOperationsRefusal,
} from '#/content/operations'
import { readFlagsQueue } from '#/content/profile'
import { moderationSearch } from '#/content/moderation-form'
import { FlagsQueue, Operations } from '#/ui/operations'
import { ModerationStatus } from '#/ui/moderation-notice'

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
    const [page, flags] = await Promise.all([
      readOperationsPage({ data: deps }),
      readFlagsQueue(),
    ])
    return { page, flags }
  },
  component: OperationsPage,
})

function OperationsPage() {
  const search = Route.useSearch()
  const { page, flags } = Route.useLoaderData()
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
      <FlagsQueue flags={flags} />
    </Operations>
  )
}
