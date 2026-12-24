import { createFileRoute, notFound } from '@tanstack/react-router'
import { FailureReportScreen } from '#/ui/failure-report-screen'

// One Relatório de falha (#2924). Only an admin: for anyone else, and for a
// number with no report, the page does not exist.
export const Route = createFileRoute('/_owner/operacoes_/relatorios/$numero')({
  beforeLoad: ({ context }) => {
    if (!context.owner.admin) throw notFound()
  },
  loader: async ({ params }) => {
    const { readFailureReport } = await import('#/content/operations-page')
    const report = await readFailureReport({ data: params.numero })
    if (!report) throw notFound()
    return { report }
  },
  component: FailureReportPage,
})

function FailureReportPage() {
  const { report } = Route.useLoaderData()
  return <FailureReportScreen kept={report} />
}
