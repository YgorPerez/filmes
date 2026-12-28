import { createFileRoute, redirect } from '@tanstack/react-router'
import { readCinemaSchedules, refreshSeats } from '#/content/cinemas'
import { Cinemas } from '#/ui/cinemas'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/cinemas')({
  validateSearch: ({ filme }): { filme: string | undefined } => ({
    filme:
      typeof filme === 'string' || typeof filme === 'number'
        ? String(filme)
        : undefined,
  }),
  beforeLoad: ({ context: { owner } }) => {
    if (owner.borrowed) throw redirect({ href: '/explorar' })
  },
  loader: () => readCinemaSchedules(),
  pendingComponent: pendingShape('list'),
  component: CinemaPage,
})

function CinemaPage() {
  const owner = Route.useRouteContext().owner.person
  const { filme } = Route.useSearch()
  return (
    <Cinemas
      key={JSON.stringify([owner, filme])}
      refresh={(ids, purchase) =>
        refreshSeats({
          data: { ids, purchase },
          signal: AbortSignal.timeout(22_000),
        })
      }
      initialTitle={filme}
      owner={owner}
      schedules={Route.useLoaderData()}
    />
  )
}
