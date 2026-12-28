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

// Keep two readers at most. A requested time may be queued, in flight,
// or already counted. Only the last case needs an extra read.
function comparisonQueue(ids: string[]) {
  const queue = [...ids]
  const completed = new Set<string>()
  let priority: string | undefined
  return {
    prioritize(id: string) {
      priority = id
      const index = queue.indexOf(id)
      if (index >= 0) queue.splice(index, 1)
      if (index >= 0 || completed.has(id)) queue.unshift(id)
    },
    async run(
      signal: AbortSignal,
      check: (id: string) => Promise<void>,
      count: () => void,
      clear: () => void,
    ) {
      async function worker() {
        while (queue.length && !signal.aborted) {
          const id = queue.shift()!
          await check(id)
          if (signal.aborted) return
          if (!completed.has(id)) count()
          completed.add(id)
          if (priority === id) {
            priority = undefined
            clear()
          }
        }
      }
      await Promise.all([worker(), worker()])
    },
  }
}

export function useChecks(refresh: Refresh = async () => [], film = false) {
  const queue = useRef<ReturnType<typeof comparisonQueue> | null>(null)
  const active = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<{
    done: number
    total: number
    status: 'running' | 'cancelled' | 'done'
  } | null>(null)
  useLayoutEffect(() => () => active.current?.abort(), [])
  const [pending, setPending] = useState<SeatRequest | null>(null)
  const { checks, setChecks, apply } = useSeatMaps(refresh, film, pending)
  function cancel() {
    active.current?.abort()
    active.current = null
    queue.current = null
    setPending(null)
    setProgress((current) => current && { ...current, status: 'cancelled' })
  }

  const comparing = progress?.status === 'running'

  function canStart(request: SeatRequest, compare: boolean) {
    if (!active.current) return true
    if (compare || !comparing) return false
    if (request.purchase) {
      cancel()
      return true
    }
    queue.current?.prioritize(request.ids[0]!)
    setPending(request)
    return false
  }

  async function read(request: SeatRequest, compare = false) {
    if (!canStart(request, compare)) return
    const controller = new AbortController()
    active.current = controller
    setPending(compare ? null : request)
    if (compare) {
      // A new search invalidates previous checkout confirmations.
      setChecks(new Map())
      queue.current = comparisonQueue(request.ids)
      setProgress({ done: 0, total: request.ids.length, status: 'running' })
      await queue.current.run(
        controller.signal,
        (id) => apply({ ids: [id], purchase: false }, controller.signal),
        () => setProgress((p) => p && { ...p, done: p.done + 1 }),
        () => setPending(null),
      )
    } else await apply(request, controller.signal)
    if (!controller.signal.aborted) {
      if (compare) setProgress((p) => p && { ...p, status: 'done' })
      active.current = null
      queue.current = null
      setPending(null)
    }
  }
  return { checks, read, pending, progress, cancel, comparing }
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
