import { useSeats } from './cinema-seats'
import { useState } from 'react'
import type { Showtime } from '#/content/cinemas'
import { useHydrated } from './post-form'
import { openStorage } from './open-storage'
import {
  features,
  optionByValue,
  type Choices,
  type CinemaFeature,
} from './cinema-features'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function readChoices(key: string): Choices {
  const initial: Choices = {}
  if (typeof window === 'undefined') return initial
  try {
    const data: unknown = JSON.parse(openStorage()?.getItem(key) ?? '{}')
    if (!isRecord(data)) return initial
    for (const feature of features) {
      const option = optionByValue.get(data[feature])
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
    const option = optionByValue.get(value)
    if (!option) return
    const next = { ...saved, [feature]: option.value }
    setSaved(next)
    saveChoices(key, next)
  }
  return { choices: hydrated ? saved : {}, choose }
}

export function useShowtimeFilters(owner: string) {
  const seats = useSeats(owner)
  const { choices, choose } = useChoices(owner)
  const [days, setDays] = useState(() => new Set<string>())
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const invalid = Boolean(until && from > until)
  function matches({ day, time }: Showtime) {
    return (
      (!days.size || days.has(day)) && time >= from && (!until || time <= until)
    )
  }
  return {
    seats,
    choices,
    choose,
    days,
    clearDays: () => setDays(new Set()),
    toggleDay(day: string) {
      const next = new Set(days)
      if (next.has(day)) next.delete(day)
      else next.add(day)
      setDays(next)
    },
    from,
    setFrom,
    until,
    setUntil,
    invalid,
    matches,
  }
}
