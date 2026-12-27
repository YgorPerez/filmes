import { createFileRoute, redirect } from '@tanstack/react-router'
import { readCinemaSchedules } from '#/content/cinemas'
import { Cinemas } from '#/ui/cinemas'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/cinemas')({
  beforeLoad: ({ context: { owner } }) => {
    if (owner.borrowed) throw redirect({ href: '/explorar' })
  },
  loader: () => readCinemaSchedules(),
  pendingComponent: pendingShape('list'),
  component: CinemaPage,
})

function CinemaPage() {
  const owner = Route.useRouteContext().owner.person
  return <Cinemas key={owner} owner={owner} schedules={Route.useLoaderData()} />
}
