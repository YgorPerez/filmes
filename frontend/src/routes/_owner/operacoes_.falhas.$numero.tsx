import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFailureReport } from '#/content/operations'
import { FailureReportScreen } from '#/ui/failure-report-screen'

// One Relatório de falha (#2924). Only an admin: for anyone else, and for a
// number with no report, the page does not exist.
export const Route = createFileRoute('/_owner/operacoes_/falhas/$numero')({
  beforeLoad: ({ context }) => {
    if (!context.owner.admin) throw notFound()
  },
  loader: async ({ params }) => {
    const number = /^\d{1,15}$/.test(params.numero) ? Number(params.numero) : 0
    const report = await readFailureReport({ data: number })
    if (!report) throw notFound()
    return { report }
  },
  component: FailureReportPage,
})

function FailureReportPage() {
  const { report } = Route.useLoaderData()
  return <FailureReportScreen kept={report} />
}
