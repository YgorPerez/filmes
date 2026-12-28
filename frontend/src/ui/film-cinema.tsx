import { readFailed } from '@filmes/finder/failure-report'
import { useQuery } from '@tanstack/react-query'
import { readCinemaSchedules, requestCinemaSeats } from '#/content/cinemas'
import { Cinemas, Coverage } from './cinemas'
import { Button } from './ds/button'

export default function FilmCinema({
  owner,
  film,
}: {
  owner: string
  film: string
}) {
  const { data, isFetching, refetch } = useQuery({
    queryKey: ['cinema-schedules', owner],
    queryFn: () => readCinemaSchedules({ data: true }).catch(readFailed),
    staleTime: 60_000,
    retry: false,
  })
  // Only show sessions verified for this ID, even if the programme changed
  // since the film tab was offered.
  const titles = data?.titles?.[film]
  if (!data || !titles?.length)
    return (
      <div className="grid justify-items-start gap-3">
        <p role="status">
          {isFetching
            ? 'Carregando horários…'
            : 'Não foi possível confirmar sessões para este filme.'}
        </p>
        {!isFetching && (
          <Button variant="secondary" onClick={() => void refetch()}>
            Consultar novamente
          </Button>
        )}
        {data && <Coverage schedules={data.schedules} />}
      </div>
    )
  return (
    <Cinemas
      key={owner}
      owner={owner}
      today={data.schedules[0]?.today}
      filmTitles={titles}
      schedules={data.schedules}
      refresh={requestCinemaSeats}
    />
  )
}
