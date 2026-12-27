import { useHydrated } from '@tanstack/react-router'
import { openStorage } from './open-storage'
import {
  TripOriginPicker,
  type TripOrigin,
  type LocationProvider,
} from './trip-origin'
import { useState } from 'react'
import type { Cinema, Showtime } from '@filmes/finder/cinema-schedules'
import { Button } from './ds/button'
import { TextField } from './ds/field'

type Point = { latitude: number; longitude: number }

// Public Ingresso.com theater listings (954 and 804), checked 2026-12-27.
const points: Record<Cinema['id'], Point> = {
  mooca: { latitude: -23.57975, longitude: -46.59441 },
  guarulhos: { latitude: -23.48816, longitude: -46.54954 },
}

const radians = (degrees: number) => (degrees * Math.PI) / 180
function distance(from: Point, to: Point) {
  const a =
    Math.sin(radians(from.latitude - to.latitude) / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(radians(from.longitude - to.longitude) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a)))
}

function useFavoriteCinemas(owner: string) {
  const hydrated = useHydrated()
  const key = 'finder:cinemas:favorites:' + owner
  const [saved, setSaved] = useState(
    () => openStorage()?.getItem(key)?.split(',') ?? [],
  )
  const favorites = new Set(hydrated ? saved : [])
  function toggle(id: Cinema['id']) {
    const next = new Set(favorites)
    if (!next.delete(id)) next.add(id)
    setSaved([...next])
    const storage = openStorage()
    if (!storage) return
    try {
      storage.setItem(key, [...next].join(','))
    } catch {
      // A full store still lets her keep favorites for this visit.
    }
  }
  return { favorites, toggle }
}
export function useCinemaRadius(owner: string) {
  const { favorites, toggle } = useFavoriteCinemas(owner)
  const [origin, setOrigin] = useState<TripOrigin | null>(null)
  const [km, setKm] = useState('10')
  const limit = Number(km)
  const invalid = !km || !Number.isFinite(limit) || limit < 0
  function proximity(cinema: Cinema) {
    return origin ? distance(origin, points[cinema.id]) : 0
  }
  function outsideRadius(cinema: Cinema) {
    return !invalid && proximity(cinema) > limit
  }
  function groups(items: Showtime[], verified: (item: Showtime) => boolean) {
    const confirmed: Showtime[] = []
    const nearby: Showtime[] = []
    const outside: Showtime[] = []
    for (const item of items) {
      if (outsideRadius(item.cinema)) outside.push(item)
      else if (verified(item)) confirmed.push(item)
      else nearby.push(item)
    }
    return [
      {
        title: 'Assentos disponíveis',
        films: Map.groupBy(confirmed, (item) => item.title),
      },
      { title: 'A conferir', films: Map.groupBy(nearby, (item) => item.title) },
      {
        title: 'Favoritos fora do raio',
        films: Map.groupBy(outside, (item) => item.title),
      },
    ]
  }
  function label(cinema: Cinema) {
    if (!origin) return cinema.name
    return (
      cinema.name +
      ' · ' +
      proximity(cinema).toFixed(1).replace('.', ',') +
      ' km'
    )
  }
  return {
    favorites,
    toggle,
    km,
    setKm,
    invalid,
    origin,
    setOrigin,
    proximity,
    outsideRadius,
    groups,
    label,
  }
}

export function CinemaRadius({
  radius,
  cinemas,
  location,
}: {
  location?: LocationProvider
  radius: ReturnType<typeof useCinemaRadius>
  cinemas: Cinema[]
}) {
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-3 font-bold text-brand-ink">
        Distância e cinemas favoritos
        {radius.origin && !radius.invalid && ' · Até ' + radius.km + ' km'}
      </summary>
      <div className="flex flex-col gap-3">
        <TripOriginPicker location={location} choose={radius.setOrigin} />
        <RadiusControl radius={radius} />
        <p className="text-body-m font-bold">
          Cinemas favoritos neste navegador
        </p>
        <div className="flex flex-wrap gap-2">
          {cinemas.map((cinema) => {
            const selected = radius.favorites.has(cinema.id)
            return (
              <Button
                key={cinema.id}
                size="seat"
                selected={selected}
                aria-pressed={selected}
                onClick={() => radius.toggle(cinema.id)}
              >
                {cinema.name}
              </Button>
            )
          })}
        </div>
      </div>
    </details>
  )
}

function RadiusControl({
  radius,
}: {
  radius: ReturnType<typeof useCinemaRadius>
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <TextField
        label="Raio em km"
        type="number"
        min={0}
        step="any"
        value={radius.km}
        error={
          radius.invalid
            ? 'Use zero ou mais. O raio está desativado.'
            : undefined
        }
        onChange={(event) => radius.setKm(event.target.value)}
      />
      {radius.origin && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-m">{radius.origin.label} · Em linha reta</p>
          <Button variant="quiet" onClick={() => radius.setOrigin(null)}>
            Limpar ponto de partida
          </Button>
        </div>
      )}
    </div>
  )
}
