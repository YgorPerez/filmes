import { createFileRoute, redirect } from '@tanstack/react-router'
import { readCinemaSchedules, requestCinemaSeats } from '#/content/cinemas'
import { cinemaTabPath } from '#/content/paths'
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
  loaderDeps: ({ search }) => ({
    film: search.filme,
    all: search.programacao === 'toda',
  }),
  beforeLoad: ({ context: { owner } }) => {
    if (owner.borrowed) throw redirect({ href: '/explorar' })
  },
  loader: async ({ deps: { all, film } }) => {
    const { schedules, titles } = await readCinemaSchedules({ data: all })
    if (film && titles) {
      const matches = Object.keys(titles).filter((id) =>
        titles[id]?.includes(film),
      )
      if (matches.length === 1)
        throw redirect({ href: cinemaTabPath(matches[0]!) })
    }
    return { schedules }
  },
  pendingComponent: pendingShape('list'),
  component: CinemaPage,
})

function CinemaPage() {
  const owner = Route.useRouteContext().owner.person
  const { filme, programacao } = Route.useSearch()
  const { schedules } = Route.useLoaderData()
  return (
    <Cinemas
      key={JSON.stringify([owner, filme, programacao])}
      refresh={requestCinemaSeats}
      initialTitle={filme}
      allShowtimes={programacao === 'toda'}
      owner={owner}
      schedules={schedules}
      initialTitles={filme && programacao === 'toda' ? [] : undefined}
    />
  )
}
