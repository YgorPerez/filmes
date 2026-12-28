import { seatCheckKey, seatBatchSize } from '#/content/seat-checks'
import { reportFailure } from '@filmes/finder/failure-report'
import {
  type CinemaSchedule,
  type SeatMap,
  type Showtime,
} from '@filmes/finder/cinema-schedules'
import { useEffect, useState } from 'react'
import type { useShowtimeFilters } from './use-showtime-filters'
import { Button } from './ds/button'

type Check = { map: SeatMap | null; expires: number; retry: boolean }
type CheckedMap = (SeatMap | { temporary: true }) & { remainingMs: number }
export type Refresh = (
  ids: string[],
  purchase: boolean,
) => Promise<(CheckedMap | null)[]>

async function readMaps(refresh: Refresh, ids: string[], purchase: boolean) {
  try {
    return await refresh(ids, purchase)
  } catch (error) {
    reportFailure({
      operation: 'action',
      code:
        error instanceof TypeError
          ? 'cinema_seats_network'
          : 'cinema_seats_failed',
    })
    return []
  }
}

function useChecks(refresh: Refresh) {
  const [checks, setChecks] = useState(() => new Map<string, Check>())
  const [pending, setPending] = useState<boolean | string>(false)
  // Don't remove the original suggestion while Comprar is comparing it
  // with a fresh map. Expiry never triggers a provider request.
  useEffect(() => {
    const expiring = [...checks].filter(([id]) => id !== pending)
    if (!expiring.length) return
    const next = Math.min(...expiring.map(([, check]) => check.expires))
    const timer = setTimeout(
      () => {
        const now = Date.now()
        setChecks(
          (current) =>
            new Map(
              [...current].filter(
                ([id, check]) => id === pending || check.expires > now,
              ),
            ),
        )
      },
      Math.max(0, next - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [checks, pending])

  async function read(ids: string[], purchase = false) {
    const start = Date.now()
    setPending(purchase ? ids[0]! : true)
    const maps = await readMaps(refresh, ids, purchase)
    setPending(false)
    const now = Date.now()
    setChecks((current) => {
      const next = new Map(current)
      ids.forEach((id, i) => {
        const result = maps[i]
        const map = result && 'rows' in result ? result : null
        // An unverified result only shows a message. It never blocks a retry.
        const expires = result ? start + result.remainingMs : now + 5000
        if (expires > now) next.set(id, { map, expires, retry: !result })
        else next.delete(id)
      })
      return next
    })
  }
  return { checks, read, pending: Boolean(pending) }
}

export function useInventory(
  schedules: CinemaSchedule[],
  filters: ReturnType<typeof useShowtimeFilters>,
  refresh: Refresh = async () => [],
) {
  const { checks, read, pending } = useChecks(refresh)
  const inventory = {
    pending,
    check: (id: string, purchase = false) => read([id], purchase),
    criteria: JSON.stringify([
      filters.choices,
      filters.seats.partySize,
      filters.seats.minimumRow,
    ]),
  }
  const updated = schedules.map((schedule) => ({
    ...schedule,
    showtimes: schedule.showtimes.map((item) => {
      const check = checks.get(seatCheckKey(item))
      return check ? { ...item, seatMap: check.map, retry: check.retry } : item
    }),
  }))
  return { inventory, updated, read }
}

export function SeatComparison({
  items,
  pending,
  read,
}: {
  items: (Showtime & { retry?: boolean })[]
  pending: boolean
  read: RefreshChecks
}) {
  const eligible = items.filter((item) => item.canCheckSeats)
  if (!eligible.length) return null
  const remaining = [
    ...new Set(
      eligible.filter((item) => item.seatMap === undefined).map(seatCheckKey),
    ),
  ]
  const candidates = remaining.length
    ? remaining
    : eligible.filter((item) => item.retry).map(seatCheckKey)
  const batch = candidates.slice(0, seatBatchSize)
  return (
    <div className="flex flex-col items-start gap-2">
      <Button disabled={pending || !batch.length} onClick={() => read(batch)}>
        {pending ? 'Verificando horários' : 'Comparar assentos'}
        {batch.length > 0 && ' · ' + batch.length}
      </Button>
      <p role="status" className="text-caption text-fg-2">
        {remaining.length > seatBatchSize &&
          'Até ' +
            seatBatchSize +
            ' horários por vez. Compare de novo para verificar os demais. '}
        {batch.length === 0 && 'Consulta concluída. '}
        {remaining.length > 0 &&
          eligible.length > remaining.length &&
          'Horários ainda sem consulta: ' + remaining.length + '. '}
        Os resultados valem por até 30 segundos. Ao comprar, verificamos de
        novo.
      </p>
    </div>
  )
}
type RefreshChecks = (ids: string[]) => Promise<void>
