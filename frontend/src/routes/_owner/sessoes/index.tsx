import { createFileRoute } from '@tanstack/react-router'
import {
  PENDING_FEEDBACK_FILTER,
  SESSION_DELETED_NOTICE,
} from '#/content/session-paths'
import { readSessions } from '#/content/sessions'
import { SessionList } from '#/ui/sessions'
import { pendingShape } from '#/ui/page-skeleton'

export const Route = createFileRoute('/_owner/sessoes/')({
  validateSearch: (search) => ({
    filtro:
      search.filtro === PENDING_FEEDBACK_FILTER
        ? PENDING_FEEDBACK_FILTER
        : undefined,
    feito:
      search.feito === SESSION_DELETED_NOTICE
        ? SESSION_DELETED_NOTICE
        : undefined,
  }),
  loaderDeps: ({ search }) => ({
    pendingOnly: search.filtro === PENDING_FEEDBACK_FILTER,
  }),
  loader: ({ deps }) => readSessions({ data: deps.pendingOnly }),
  component: SessionsPage,
  pendingComponent: pendingShape('list'),
})

function SessionsPage() {
  const { filtro, feito } = Route.useSearch()
  const { owner } = Route.useRouteContext()
  return (
    <SessionList
      sessions={Route.useLoaderData()}
      pendingOnly={filtro === PENDING_FEEDBACK_FILTER}
      viewer={owner.person}
      deleted={feito === SESSION_DELETED_NOTICE}
    />
  )
}
