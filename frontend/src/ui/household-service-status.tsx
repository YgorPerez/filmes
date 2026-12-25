// The live status badge of a service the Casa configured (#2132, map
// #2129): the page opens without it, and it fills in when the read after
// the page answers; until then the slot shows its skeleton, never a
// spinner. One read answers every section of the page.
import { useQuery } from '@tanstack/react-query'
import { readHouseholdServiceStatus } from '#/content/household-collection'
import {
  statusLine,
  type ServiceStatus,
  type ServiceStatuses,
} from '@filmes/finder/administration'
import { ServiceStatusLine, ServiceStatusWaiting } from './service-status-line'

/** What the Casa's services answer now: one read for the whole page. */
export const useServiceStatus = (household: string, enabled = true) =>
  useQuery({
    queryKey: ['casa', household, 'servicos'],
    queryFn: () => readHouseholdServiceStatus({ data: household }),
    enabled,
  })

/** The badge of what `pick` finds in the answer. */
export function ServiceStatusBadge<Detail>({
  household,
  pick,
  copy,
}: {
  household: string
  pick: (statuses: ServiceStatuses) => ServiceStatus<Detail> | undefined
  copy: { active: (detail: Detail) => string; refused: string }
}) {
  const read = useServiceStatus(household)
  if (read.isPending) return <ServiceStatusWaiting />
  const status = read.data && pick(read.data)
  if (!status) return null
  return (
    <ServiceStatusLine state={status.state}>
      {statusLine(status, copy)}
    </ServiceStatusLine>
  )
}
