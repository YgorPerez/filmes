import type { KindFields } from './kind-choices.ts'
import { shortDate } from './dates.ts'

// Keep the native client independent of the engine entry point. The server
// checks the inferred request against episodeCalendar at the call site.
type CalendarView = 'week' | 'season'

export type CalendarSearch = KindFields & {
  readonly vista?: 'semana' | 'temporada'
  readonly data?: string
  readonly todas?: 'sim'
}

/** A film-only selection has no episodes. Open the full week in that case. */
export function calendarKind(search: KindFields) {
  const include = search.tipo?.split(',')
  const exclude = search['sem-tipo']?.split(',')
  const allows = (kind: string) =>
    (!include || include.includes(kind)) && !exclude?.includes(kind)
  const anime = allows('anime')
  return anime === allows('serie') ? undefined : anime ? 'anime' : 'serie'
}

export function calendarRequest(
  search: CalendarSearch,
  timeZone: string,
  viewer?: string,
) {
  const view: CalendarView = search.vista === 'semana' ? 'week' : 'season'
  const week = view === 'week'
  const kind = week ? calendarKind(search) : 'anime'
  const kinds: ('anime' | 'show')[] = []
  if (kind !== 'serie') kinds.push('anime')
  if (kind !== 'anime') kinds.push('show')
  return {
    view,
    viewer,
    timeZone,
    date: search.data,
    kinds,
    followed: week && !!viewer && !search.todas,
  }
}

const seasons = ['Inverno', 'Primavera', 'Verão', 'Outono']

export function calendarPeriod(view: CalendarView, from: string, to: string) {
  const week = view === 'week'
  const first = new Date(from)
  const shift = (direction: number) => {
    const date = new Date(from)
    if (week) date.setUTCDate(date.getUTCDate() + direction * 7)
    else date.setUTCMonth(date.getUTCMonth() + direction * 3)
    return date.toISOString().slice(0, 10)
  }
  const label = week
    ? `${shortDate(from, Number(to.slice(0, 4)))} a ${shortDate(to)}`
    : `${seasons[first.getUTCMonth() / 3]} de ${first.getUTCFullYear()}`
  return { label, previous: shift(-1), next: shift(1) }
}

export function calendarDays<T extends { id: string; date: string }>(
  items: readonly T[],
) {
  const days = new Map<string, T[]>()
  for (const item of new Map(items.map((item) => [item.id, item])).values()) {
    const group = days.get(item.date)
    if (group) group.push(item)
    else days.set(item.date, [item])
  }
  return [...days]
}

export function nextBroadcast<T extends { airsAt: string | null }>(
  items: readonly T[],
  now: number,
) {
  let next: T | undefined
  let at = Infinity
  for (const item of items) {
    if (!item.airsAt) continue
    const instant = Date.parse(item.airsAt)
    if (instant > now && instant < at) {
      next = item
      at = instant
    }
  }
  if (!next) return null
  const minutes = Math.ceil((at - now) / 60000)
  const hours = Math.floor(minutes / 60)
  return {
    item: next,
    remaining: hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`,
  }
}

export const CALENDAR_WORDS = {
  kinds: [
    ['Tudo', undefined],
    ['Séries', 'serie'],
    ['Anime', 'anime'],
  ],
  followed: 'Acompanho',
  all: 'Todas',
  week: {
    title: 'Semana',
    previous: 'Semana anterior',
    next: 'Próxima semana',
    empty: 'Nenhum episódio nesta semana.',
  },
  season: {
    title: 'Temporada',
    previous: 'Temporada anterior',
    next: 'Próxima temporada',
    empty: 'Nenhum anime nesta temporada.',
  },
  note: (zone: string) =>
    `Horários no seu fuso (${zone}). Para anime, vale a exibição no Japão. A estreia no streaming no Brasil pode ser em outro horário.`,
} as const

export function airingLabel(
  item: {
    season: number | null
    number: number
    time: string | null
    watched: boolean
  },
  personal: boolean,
) {
  return [
    item.season !== null && `Temporada ${item.season}`,
    `Episódio ${item.number}`,
    item.time ?? 'Horário a confirmar',
    personal && item.watched && 'Já vi',
  ]
    .filter(Boolean)
    .join(' · ')
}

export type CalendarPage = {
  view: CalendarView
  from: string
  to: string
  timeZone: string
  items: {
    id: string
    show: string
    title: string
    season: number | null
    number: number
    date: string
    time: string | null
    airsAt: string | null
    source: 'simkl' | 'tmdb'
    url: string | null
    watched: boolean
  }[]
}
