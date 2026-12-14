import { createFileRoute, redirect } from '@tanstack/react-router'
import { historyWatchPath } from '#/content/person-action'

// An entry of the Diário moved into her Histórico (#1743, map #1740): the
// old address opens it there, with its Curtidas and comments.
export const Route = createFileRoute('/u/$handle/diario/$id')({
  beforeLoad: ({ params }) => {
    throw redirect({
      href: historyWatchPath(params.handle, params.id),
      statusCode: 301,
    })
  },
})
