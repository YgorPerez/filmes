import { useState } from 'react'
import type { Showtime } from '@filmes/finder/cinema-schedules'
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

export function validSeatCount(value: string) {
  return Number.isSafeInteger(Number(value)) && Number(value) > 0
}
function savedRow(key: string) {
  try {
    const value = openStorage()?.getItem(key)
    if (value && validSeatCount(value)) return value
  } catch {
    // Disabled storage leaves the default in place.
  }
  return '1'
}
export function useSeats(owner: string) {
  const key = 'finder:cinemas:minimum-row:' + owner
  const hydrated = useHydrated()
  const [size, setSize] = useState('1')
  const [saved, setSaved] = useState(() => savedRow(key))
  const row = hydrated ? saved : '1'
  function setRow(value: string) {
    setSaved(value)
    if (!validSeatCount(value)) return
    const storage = openStorage()
    if (!storage) return
    try {
      storage.setItem(key, value)
    } catch {
      // A full store still lets this search use the new row.
    }
  }
  return {
    invalid: !validSeatCount(row) || !validSeatCount(size),
    size,
    setSize,
    row,
    setRow,
    partySize: Number(size),
    minimumRow: Number(row),
  }
}

export function useShowtimeFilters(owner: string, available?: string[]) {
  const seats = useSeats(owner)
  const { choices, choose } = useChoices(owner)
  const [selected, setDays] = useState(() => new Set<string>())
  const relevant = available?.filter((day) => selected.has(day))
  const days = relevant
    ? new Set(relevant.length ? relevant : available?.slice(0, 1))
    : selected
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const invalid = Boolean(until && from > until)
  function exclusions({ day, time }: Showtime) {
    const reasons: string[] = []
    if (days.size && !days.has(day)) reasons.push('Dia não selecionado')
    if (time < from || (until && time > until))
      reasons.push('Fora do intervalo')
    return reasons
  }
  return {
    seats,
    choices,
    choose,
    days,
    clearDays: () => setDays(new Set(available)),
    toggleDay(day: string) {
      const next = new Set(days)
      if (next.has(day)) next.delete(day)
      else next.add(day)
      if (!available || next.size) setDays(next)
    },
    from,
    setFrom,
    until,
    setUntil,
    invalid,
    exclusions,
  }
}
