import {
  seatCheckKey,
  seatBatchSize,
  type SeatRequest,
} from '#/content/seat-checks'
import { reportFailure } from '@filmes/finder/failure-report'
import {
  type CinemaSchedule,
  type SeatMap,
  type Showtime,
} from '@filmes/finder/cinema-schedules'
import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import type { useShowtimeFilters } from './use-showtime-filters'
import type { Inventory } from './cinema-checkout'
import { Button } from './ds/button'

type Check = {
  stale?: boolean
  map: SeatMap | null
  expires: number
  retry: boolean
}
type CheckedMap = (SeatMap | { temporary: true }) & { remainingMs: number }
export type Refresh = (
  request: SeatRequest,
  signal?: AbortSignal,
) => Promise<(CheckedMap | null)[]>

async function readMaps(
  refresh: Refresh,
  request: SeatRequest,
  signal?: AbortSignal,
) {
  try {
    return await refresh(request, signal)
  } catch (error) {
    // The viewer cancelled or changed criteria. No provider failure occurred.
    if (signal?.aborted) return []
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

function useExpiringChecks(film: boolean, pending: SeatRequest | null) {
  const [checks, setChecks] = useState(() => new Map<string, Check>())
  const buying = pending?.purchase ? pending.ids[0] : undefined
  // Don't remove the original suggestion while Comprar is comparing it
  // with a fresh map. Expiry never triggers a provider request.
  useEffect(() => {
    const expiring = [...checks].filter(
      ([id, check]) =>
        id !== buying && !check.stale && Number.isFinite(check.expires),
    )
    if (!expiring.length) return
    const next = Math.min(...expiring.map(([, check]) => check.expires))
    const timer = setTimeout(
      () => {
        const now = Date.now()
        setChecks((current) => {
          const next = new Map(current)
          for (const [id, check] of current) {
            if (id === buying || check.expires > now) continue
            if (film) next.set(id, { ...check, stale: true })
            else next.delete(id)
          }
          return next
        })
      },
      Math.max(0, next - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [checks, buying, film])

  return { checks, setChecks }
}

function useSeatMaps(
  refresh: Refresh,
  film: boolean,
  pending: SeatRequest | null,
) {
  const { checks, setChecks } = useExpiringChecks(film, pending)
  async function apply(request: SeatRequest, signal: AbortSignal) {
    const { ids } = request
    const start = Date.now()
    const maps = await readMaps(refresh, request, signal)
    if (signal.aborted) return
    const now = Date.now()
    setChecks((current) => {
      const next = new Map(current)
      ids.forEach((id, i) => {
        const result = maps[i]
        const map = result && 'rows' in result ? result : null
        // An unverified result only shows a message. It never blocks a retry.
        const expires = result ? start + result.remainingMs : now + 5000
        if (film)
          next.set(id, {
            map,
            expires: map ? expires : Infinity,
            stale: !!map && now >= expires,
            retry: !map,
          })
        else if (expires > now) next.set(id, { map, expires, retry: !result })
        else next.delete(id)
      })
      return next
    })
  }
  return { checks, setChecks, apply }
}

export function useChecks(refresh: Refresh = async () => [], film = false) {
  const active = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<{
    done: number
    total: number
    cancelled: boolean
  } | null>(null)
  useLayoutEffect(() => () => active.current?.abort(), [])
  const [pending, setPending] = useState<SeatRequest | null>(null)
  const { checks, setChecks, apply } = useSeatMaps(refresh, film, pending)
  function cancel() {
    active.current?.abort()
    active.current = null
    setPending(null)
    setProgress((current) => current && { ...current, cancelled: true })
  }

  const comparing =
    !!progress && !progress.cancelled && progress.done < progress.total

  async function read(request: SeatRequest, compare = false) {
    if (active.current) {
      if (compare || !comparing) return
      cancel()
    }
    const controller = new AbortController()
    active.current = controller
    setPending(request)
    if (compare) {
      // A new search invalidates previous checkout confirmations.
      setChecks(new Map())
      const queue = request.ids.values()
      setProgress({ done: 0, total: request.ids.length, cancelled: false })
      async function worker() {
        for (const id of queue) {
          await apply({ ids: [id], purchase: false }, controller.signal)
          if (controller.signal.aborted) return
          setProgress(
            (current) => current && { ...current, done: current.done + 1 },
          )
        }
      }
      await Promise.all([worker(), worker()])
    } else await apply(request, controller.signal)
    if (!controller.signal.aborted) {
      active.current = null
      setPending(null)
    }
  }
  return {
    checks,
    read,
    pending: comparing ? null : pending,
    progress,
    cancel,
    comparing,
  }
}

export function useInventory(
  schedules: CinemaSchedule[],
  filters: ReturnType<typeof useShowtimeFilters>,
  refresh: Refresh = async () => [],
) {
  const { checks, read, pending } = useChecks(refresh)
  const inventory = {
    pending,
    check: read,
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
  return { inventory, updated }
}

export function SeatComparison({
  items,
  inventory,
}: {
  items: (Showtime & { retry?: boolean })[]
  inventory: Inventory
}) {
  const pending = !!inventory.pending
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
      <Button
        disabled={pending || !batch.length}
        onClick={() => inventory.check({ ids: batch, purchase: false })}
      >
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
