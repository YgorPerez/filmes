import { dateLabel } from '@filmes/finder/cinema-schedules'
import { SeatFields } from './cinema-seats'
import type { CinemaSchedule } from '@filmes/finder/cinema-schedules'
import { Button } from './ds/button'
import { TextField, Select } from './ds/field'
import {
  features,
  options,
  optionByValue,
  type filterShowtimes,
} from './cinema-features'
import type { useShowtimeFilters } from './use-showtime-filters'

type Filters = ReturnType<typeof useShowtimeFilters>

export function Exclusions({
  excluded,
  compact,
}: {
  compact?: boolean
  excluded: ReturnType<typeof filterShowtimes>['excluded']
}) {
  if (!excluded.length) return null
  const reasons = Map.groupBy(
    excluded.flatMap((match) => match.violations),
    (reason) => reason,
  )
  const summary =
    excluded.length === 1
      ? '1 horário ficou fora'
      : excluded.length + ' horários ficaram fora'
  const details = (
    <p className="text-caption text-fg-2">
      {[...reasons]
        .map(([reason, hits]) => reason + ' (' + hits.length + ')')
        .join(' · ')}
    </p>
  )
  return compact ? (
    <details>
      <summary className="min-h-11 cursor-pointer py-3 text-control-s text-brand-ink">
        {summary}
      </summary>
      {details}
    </details>
  ) : (
    <div role="status" className="text-body-m">
      <p>{summary}</p>
      {details}
    </div>
  )
}

function DayPicker({ days, filters }: { days: string[]; filters: Filters }) {
  return (
    <fieldset>
      <legend className="mb-2 text-control-s">Dias</legend>
      <div className="flex flex-wrap gap-2">
        <Button
          size="seat"
          selected={!filters.days.size}
          aria-pressed={!filters.days.size}
          onClick={filters.clearDays}
        >
          Todos os dias
        </Button>
        {days.map((day) => {
          const active = filters.days.has(day)
          return (
            <Button
              key={day}
              size="seat"
              selected={active}
              aria-pressed={active}
              onClick={() => filters.toggleDay(day)}
            >
              {dateLabel(day)}
            </Button>
          )
        })}
      </div>
    </fieldset>
  )
}

function FeaturePicker({ filters }: { filters: Filters }) {
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-3 text-control-s text-brand-ink">
        <span>Idioma, formato, sala e assento</span>
        {features
          .filter(
            (feature) =>
              filters.choices[feature] &&
              filters.choices[feature] !== 'indifferent',
          )
          .map((feature) => (
            <span key={feature} className="ml-2 text-caption text-fg-2">
              {optionByValue.get(filters.choices[feature])?.label} {feature}
            </span>
          ))}
      </summary>
      <p className="mb-3 text-caption text-fg-2">
        Escolhas salvas neste navegador para o seu perfil. Confira o D-BOX em
        cada assento, mesmo se a sala oferecer essa opção.
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {features.map((feature) => (
          <Select
            key={feature}
            label={feature}
            value={filters.choices[feature] ?? 'indifferent'}
            options={options}
            onChange={(event) => filters.choose(feature, event.target.value)}
          />
        ))}
      </div>
    </details>
  )
}

export function ShowtimeFilters({
  schedules,
  filters,
}: {
  schedules: CinemaSchedule[]
  filters: Filters
}) {
  const days = [
    ...new Set(schedules.flatMap((schedule) => schedule.days)),
  ].sort()
  if (!days.length) return null
  return (
    <div className="flex flex-col gap-3">
      <DayPicker days={days} filters={filters} />
      <FilterFields filters={filters} />
    </div>
  )
}

export function FilterFields({ filters }: { filters: Filters }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid max-w-md grid-cols-2 gap-3">
        <TextField
          type="time"
          label="Início a partir de"
          value={filters.from}
          onChange={(event) => filters.setFrom(event.target.value)}
        />
        <TextField
          type="time"
          label="Início até"
          value={filters.until}
          onChange={(event) => filters.setUntil(event.target.value)}
        />
      </div>
      <SeatFields seats={filters.seats} />
      <FeaturePicker filters={filters} />
      {filters.invalid && (
        <p role="alert" className="text-caption text-error">
          O fim do intervalo precisa ser igual ou posterior ao início.
        </p>
      )}
    </div>
  )
}
