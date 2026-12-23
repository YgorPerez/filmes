import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFailure } from '#/content/operations'
import { FailureScreen } from '#/ui/failure-report-screen'

// One Falha and its reports (#2927), only for an admin, as each report is.
export const Route = createFileRoute('/_owner/operacoes_/falhas/$numero')({
  beforeLoad: ({ context }) => {
    if (!context.owner.admin) throw notFound()
  },
  loader: async ({ params }) => {
    const failure = await readFailure({ data: params.numero })
    if (!failure) throw notFound()
    return { failure }
  },
  component: FailurePage,
})

function FailurePage() {
  return <FailureScreen failure={Route.useLoaderData().failure} />
}
