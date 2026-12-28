import { readFailed } from '@filmes/finder/failure-report'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { readCinemaSchedules, requestCinemaSeats } from '#/content/cinemas'
import { cinemaTabPath } from '#/content/paths'
import type { CinemaSchedule } from '@filmes/finder/cinema-schedules'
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
    // A link to one film waits for both cinemas: either may confirm it.
    const { schedules, titles } = await readCinemaSchedules({
      data: { all, prompt: !(film && all) },
    })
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

/** The listings, once the cinema the page did not wait for answers (#4791). */
function useWholeProgramme(owner: string, first: CinemaSchedule[]) {
  const loading = first.some((schedule) => schedule.loading)
  const { data, isError } = useQuery({
    queryKey: ['cinema-schedules-whole', owner],
    queryFn: () =>
      readCinemaSchedules({ data: { all: false, prompt: false } }).catch(
        readFailed,
      ),
    enabled: loading,
    staleTime: 60_000,
    retry: false,
  })
  if (!loading) return first
  if (data) return data.schedules
  if (!isError) return first
  return first.map((schedule) =>
    schedule.loading
      ? { ...schedule, loading: false, unavailable: true }
      : schedule,
  )
}

function CinemaPage() {
  const owner = Route.useRouteContext().owner.person
  const { filme, programacao } = Route.useSearch()
  const schedules = useWholeProgramme(owner, Route.useLoaderData().schedules)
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
