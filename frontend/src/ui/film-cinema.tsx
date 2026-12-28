import { readFailed } from '@filmes/finder/failure-report'
import { useQuery } from '@tanstack/react-query'
import { readCinemaSchedules, requestCinemaSeats } from '#/content/cinemas'
import { Cinemas } from './cinemas'

export default function FilmCinema({
  owner,
  film,
}: {
  owner: string
  film: string
}) {
  const { data, isPending } = useQuery({
    queryKey: ['cinema-schedules', owner],
    queryFn: () =>
      readCinemaSchedules({ data: { all: true, prompt: false } }).catch(
        readFailed,
      ),
    staleTime: 60_000,
    retry: false,
  })
  if (!data)
    return (
      <p role="status">
        {isPending ? 'Carregando horários…' : 'Programação indisponível'}
      </p>
    )
  // Match the current programme again by ID. Never fall back to a text search
  // when a title disappeared or became ambiguous after the tab was offered.
  return (
    <Cinemas
      key={owner}
      owner={owner}
      today={data.schedules[0]?.today}
      filmTitles={data.titles?.[film] ?? []}
      schedules={data.schedules}
      refresh={requestCinemaSeats}
    />
  )
}
