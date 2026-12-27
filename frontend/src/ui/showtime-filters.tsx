import { useState } from 'react'
import type { CinemaSchedule, Showtime } from '#/content/cinemas'
import { useSeats, SeatFields } from './cinema-seats'
import { Button } from './ds/button'
import { useHydrated } from './post-form'
import { openStorage } from './open-storage'
import {
  features,
  options,
  type Choices,
  type CinemaFeature,
  type filterShowtimes,
} from './cinema-features'
import { TextField, Select } from './ds/field'

export const dateLabel = (day: string) => day.split('-').reverse().join('/')

const reais = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})
export function ticketPrice({ price, fee }: Showtime) {
  const ticket =
    price === null ? 'Preço não informado' : reais.format(price) + ' por pessoa'
  return (
    ticket +
    ' · ' +
    (fee == null
      ? 'taxas não informadas'
      : 'taxas de ' + reais.format(fee) + ' por pessoa')
  )
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function readChoices(key: string): Choices {
  const initial: Choices = {}
  if (typeof window === 'undefined') return initial
  try {
    const data: unknown = JSON.parse(openStorage()?.getItem(key) ?? '{}')
    if (!isRecord(data)) return initial
    for (const feature of features) {
      const option = options.find((entry) => entry.value === data[feature])
      if (option) initial[feature] = option.value
    }
  } catch {
    // Ignore obsolete preferences or blocked storage.
  }
  return initial
}

function saveChoices(key: string, choices: Choices) {
  try {
    openStorage()?.setItem(key, JSON.stringify(choices))
  } catch {
    // Keep this search working even if the browser blocks persistence.
  }
}

function useChoices(owner: string) {
  const key = 'finder:cinemas:features:' + owner
  const hydrated = useHydrated()
  const [saved, setSaved] = useState(() => readChoices(key))
  function choose(feature: CinemaFeature, value: string) {
    const option = options.find((entry) => entry.value === value)
    if (!option) return
    const next = { ...saved, [feature]: option.value }
    setSaved(next)
    saveChoices(key, next)
  }
  return { choices: hydrated ? saved : {}, choose }
}

export function Exclusions({
  excluded,
}: {
  excluded: ReturnType<typeof filterShowtimes>['excluded']
}) {
  if (!excluded.length) return null
  const reasons = Map.groupBy(
    excluded.flatMap((match) => match.violations),
    (reason) => reason,
  )
  return (
    <div role="status" className="text-body-m">
      <p>
        {excluded.length === 1
          ? '1 horário ficou fora'
          : excluded.length + ' horários ficaram fora'}
      </p>
      <p className="text-caption text-fg-2">
        {[...reasons]
          .map(([reason, hits]) => reason + ' (' + hits.length + ')')
          .join(' · ')}
      </p>
    </div>
  )
}

export function useShowtimeFilters(owner: string) {
  const seats = useSeats(owner)
  const { choices, choose } = useChoices(owner)
  const [days, setDays] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const invalid = Boolean(until && from > until)
  function matches({ day, time }: Showtime) {
    return (
      (!days.length || days.includes(day)) &&
      time >= from &&
      (!until || time <= until)
    )
  }
  return {
    seats,
    choices,
    choose,
    days,
    setDays,
    from,
    setFrom,
    until,
    setUntil,
    invalid,
    matches,
  }
}

export function ShowtimeFilters({
  schedules,
  filters,
}: {
  schedules: CinemaSchedule[]
  filters: ReturnType<typeof useShowtimeFilters>
}) {
  const days = [
    ...new Set(schedules.flatMap((schedule) => schedule.days)),
  ].sort()
  if (!days.length) return null
  return (
    <div className="flex flex-col gap-3">
      <fieldset>
        <legend className="mb-2 text-control-s">Dias</legend>
        <div className="flex flex-wrap gap-2">
          <Button
            size="seat"
            selected={!filters.days.length}
            aria-pressed={!filters.days.length}
            onClick={() => filters.setDays([])}
          >
            Todos os dias
          </Button>
          {days.map((day) => {
            const active = filters.days.includes(day)
            return (
              <Button
                key={day}
                size="seat"
                selected={active}
                aria-pressed={active}
                onClick={() =>
                  filters.setDays(
                    active
                      ? filters.days.filter((d) => d !== day)
                      : [...filters.days, day],
                  )
                }
              >
                {dateLabel(day)}
              </Button>
            )
          })}
        </div>
      </fieldset>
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
                {
                  options.find(
                    (option) => option.value === filters.choices[feature],
                  )?.label
                }{' '}
                {feature}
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
      {filters.invalid && (
        <p role="alert" className="text-caption text-error">
          O fim do intervalo precisa ser igual ou posterior ao início.
        </p>
      )}
    </div>
  )
}
