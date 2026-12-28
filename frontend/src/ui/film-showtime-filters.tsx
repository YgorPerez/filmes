import { dateLabel } from '@filmes/finder/cinema-schedules'
import { useState, type ReactNode } from 'react'
import { features, optionByValue } from './cinema-features'
import type { useCinemaRadius } from './cinema-radius'
import { Button } from './ds/button'
import { CHIP_STRIP } from './ds/button-class'
import { FilterFields } from './showtime-filters'
import type { useShowtimeFilters } from './use-showtime-filters'

type Filters = ReturnType<typeof useShowtimeFilters>
type Radius = ReturnType<typeof useCinemaRadius>

const weekday = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  timeZone: 'UTC',
})

function dayName(day: string, today?: string) {
  if (day === today) return 'Hoje'
  if (today && Date.parse(day) - Date.parse(today) === 86400000) return 'Amanhã'
  return weekday.format(Date.parse(day)).replace('.', '')
}

function intervalSummary({ invalid, from, until }: Filters) {
  if (invalid) return 'Revise o intervalo'
  if (!from && !until) return ''
  return (from || '00:00') + '–' + (until || '23:59')
}

function summary(filters: Filters, radius: Radius) {
  const { seats, choices } = filters
  const preferences = features.filter(
    (feature) => choices[feature] && choices[feature] !== 'indifferent',
  )
  return [
    seats.invalid
      ? 'Revise o grupo e a fileira'
      : 'Da ' + seats.row + 'ª fileira em diante',
    intervalSummary(filters),
    radius.origin && !radius.invalid && 'Até ' + radius.km + ' km',
    radius.favorites.size > 0 &&
      (radius.favorites.size === 1
        ? '1 favorito'
        : radius.favorites.size + ' favoritos'),
    ...preferences.map(
      (feature) => optionByValue.get(choices[feature])?.label + ' ' + feature,
    ),
  ]
    .filter(Boolean)
    .join(' · ')
}

function Party({ seats }: { seats: Filters['seats'] }) {
  const size = seats.partySize
  return (
    <div className="flex items-center gap-2">
      <Button
        size="square"
        variant="secondary"
        aria-label="Remover pessoa"
        disabled={size <= 1}
        onClick={() => seats.setSize(String(size - 1))}
      >
        −
      </Button>
      <span
        aria-live="polite"
        className="min-w-20 text-center text-control-s tabular-nums"
      >
        {size === 1 ? '1 pessoa' : size + ' pessoas'}
      </span>
      <Button
        size="square"
        variant="secondary"
        aria-label="Adicionar pessoa"
        onClick={() => seats.setSize(String(size + 1))}
      >
        +
      </Button>
    </div>
  )
}

type DaysProps = {
  days: string[]
  today?: string
  filters: Filters
}

function ShowtimeDays({ days, today, filters }: DaysProps) {
  return (
    <div className={CHIP_STRIP} role="group" aria-label="Dias">
      {days.map((day) => {
        const active = filters.days.has(day)
        const name = dayName(day, today)
        return (
          <Button
            key={day}
            size="seat"
            className="w-20 min-[900px]:w-18"
            selected={active}
            aria-pressed={active}
            aria-label={name + ' ' + dateLabel(day)}
            onClick={() => filters.toggleDay(day)}
          >
            <span className="flex flex-col py-2">
              <span className="text-caption capitalize">{name}</span>
              <span className="tabular-nums">{dateLabel(day).slice(0, 5)}</span>
            </span>
          </Button>
        )
      })}
      {days.length > 1 && (
        <Button variant="quiet" onClick={filters.clearDays}>
          Todos os dias
        </Button>
      )}
    </div>
  )
}

export function FilmShowtimeFilters({
  days,
  today,
  filters,
  radius,
  children,
}: DaysProps & {
  radius: Radius
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  if (!days.length) return null
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ShowtimeDays days={days} today={today} filters={filters} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Party seats={filters.seats} />
        <Button
          variant="quiet"
          icon="filter"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          Filtros
        </Button>
      </div>
      <p className="text-caption text-fg-2">{summary(filters, radius)}</p>
      {open && (
        <div className="flex flex-col gap-2 border-y border-line py-3">
          <FilterFields filters={filters} />
          {children}
          <Button
            variant="secondary"
            disabled={filters.invalid || filters.seats.invalid}
            onClick={() => setOpen(false)}
          >
            Ver horários
          </Button>
        </div>
      )}
    </div>
  )
}
