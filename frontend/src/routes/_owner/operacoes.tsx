import { createFileRoute, notFound } from '@tanstack/react-router'
import { readEvaluationPanel, readOperationsPage } from '#/content/operations'
import {
  consultSql,
  isOperationsNotice,
  isOperationsRefusal,
  replayAsked,
} from '#/content/operations-form'
import { readFlagsQueue } from '#/content/moderation'
import { moderationSearch } from '#/content/moderation-form'
import { FlagsQueue } from '#/ui/flags-queue'
import { ModerationStatus } from '#/ui/moderation-status'
import { Operations } from '#/ui/operations'

// Only an admin Dono: for anyone else the page does not exist. The server
// functions refuse a non-admin on their own.
export const Route = createFileRoute('/_owner/operacoes')({
  staticData: { wide: true },
  validateSearch: (search) => ({
    sql: consultSql(search.sql),
    repetir: replayAsked(search.repetir) ? ('sim' as const) : undefined,
    feito: isOperationsNotice(search.feito) ? search.feito : undefined,
    erro: isOperationsRefusal(search.erro) ? search.erro : undefined,
    // The answers to the Denúncias (#604).
    ...moderationSearch(search),
  }),
  loaderDeps: ({ search }) => ({ sql: search.sql, repetir: search.repetir }),
  beforeLoad: ({ context }) => {
    if (!context.owner.admin) throw notFound()
  },
  // A post loads the page again itself, once (`useFetchForm`), the shell's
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
    >
      <ModerationStatus
        notice={search.moderacao}
        refusal={search['moderacao-erro']}
      />
      <FlagsQueue flags={flags} />
    </Operations>
  )
}
