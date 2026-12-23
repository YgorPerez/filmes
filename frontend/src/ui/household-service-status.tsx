// The live status badge of a service the Casa configured (#2132, map
// #2129): the page opens without it, and it fills in when the read after
// the page answers; until then the slot shows its skeleton, never a
// spinner. One read answers every section of the page.
import { useQuery } from '@tanstack/react-query'
import { readHouseholdServiceStatus } from '#/content/household-collection'
import {
  statusLine,
  type ServiceDetails,
  type ServiceStatus,
} from '@filmes/finder/administration'
import { cx } from './ds/cx'
import { SkeletonText } from './ds/skeleton'

const STATUS_INK = {
  active: 'text-fg',
  refused: 'text-error',
  unavailable: 'text-fg-2',
}

/** What the Casa's services answer now: one read for the whole page. */
export const useServiceStatus = (household: string, enabled = true) =>
  useQuery({
    queryKey: ['casa', household, 'servicos'],
    queryFn: () => readHouseholdServiceStatus({ data: household }),
    enabled,
  })

export function ServiceStatusBadge<Service extends keyof ServiceDetails>({
  household,
  service,
  copy,
}: {
  household: string
  service: Service
  copy: {
    active: (detail: ServiceDetails[Service]) => string
    refused: string
  }
}) {
  const read = useServiceStatus(household)
  if (read.isPending) return <SkeletonText width="24ch" />
  const status = read.data?.[service] as
    | ServiceStatus<ServiceDetails[Service]>
    | undefined
  if (!status) return null
  return (
    <p
      data-service-status={status.state}
      className={cx('text-caption', STATUS_INK[status.state])}
    >
      {statusLine(status, copy)}
    </p>
  )
}
