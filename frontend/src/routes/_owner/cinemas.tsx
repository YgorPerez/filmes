import { createFileRoute, redirect } from '@tanstack/react-router'
import { readCinemaSchedules, refreshSeats } from '#/content/cinemas'
import { seatRequestTimeout } from '#/content/seat-checks'
import { Cinemas } from '#/ui/cinemas'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/cinemas')({
  validateSearch: ({ filme, programacao }) => ({
    ...(programacao === 'toda' && { programacao: 'toda' as const }),
    filme:
      typeof filme === 'string' || typeof filme === 'number'
        ? String(filme)
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ all: search.programacao === 'toda' }),
  beforeLoad: ({ context: { owner } }) => {
    if (owner.borrowed) throw redirect({ href: '/explorar' })
  },
  loader: ({ deps }) => readCinemaSchedules({ data: deps.all }),
  pendingComponent: pendingShape('list'),
  component: CinemaPage,
})

function CinemaPage() {
  const owner = Route.useRouteContext().owner.person
  const { filme, programacao } = Route.useSearch()
  const { schedules, titles } = Route.useLoaderData()
  return (
    <Cinemas
      key={JSON.stringify([owner, filme, programacao])}
      refresh={(data) =>
        refreshSeats({
          data,
          signal: AbortSignal.timeout(seatRequestTimeout),
        })
      }
      initialTitle={filme}
      allShowtimes={programacao === 'toda'}
      owner={owner}
      schedules={schedules}
      initialTitles={
        filme && titles
          ? (titles.find((group) => group.includes(filme)) ?? [])
          : undefined
      }
    />
  )
}
