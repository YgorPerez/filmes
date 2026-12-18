// The Finder's home after "Quem está assistindo?" (#1953): a hero, the first
// of Para você, and the rows below it, in one order on the web, the phone and
// the TV. The host only draws what this decides.

import { clockText } from './clock.ts'

export type HomeFilm = {
  id: string
  title: string
  /** The official YouTube trailer the server found for the hero. */
  trailer?: string | null
}

export type HomeShelf<F> = {
  slug?: string
  title: string
  films: readonly F[]
}

export type HomeRow<F> = {
  key: string
  title: string
  films: readonly F[]
}

/** Where a row of the server's goes: Para você first, the mood
 * Prateleiras in their order, then the lists, the Lançamentos and the
 * Aposta. Series close the home. */
const ORDER = ['para-voce', '*', 'da-sua-lista', 'lancamentos', 'aposta']
const LAST = ['series']

function rank(slug: string | undefined) {
  if (slug && LAST.includes(slug)) return ORDER.length + LAST.indexOf(slug)
  const at = ORDER.indexOf(slug ?? '')
  return at < 0 ? ORDER.indexOf('*') : at
}

export const GROUP_TITLE = 'Para você'
export const CONTINUE_TITLE = 'Continuar assistindo'

/** Where the viewing profile stopped a title (#1973): the position and the
 * length of what she played, in ms, and whether she took it out of
 * Continuar assistindo. A series carries the episode to watch. */
export type CardProgress = {
  position?: number
  lengthMs?: number
  dismissed?: boolean
  episode?: { code: string; episode?: string } | null
  runtimeMinutes?: number | null
  predicted?: number | null
  year?: number | null
}

/** What a title card says: the year and the previsto, how much of it she
 * saw (0 to 100) and whether it belongs in Continuar assistindo, between 3%
 * and 95% for a film (past 95% are the credits) and any episode to watch. */
export function cardInfo(film: CardProgress) {
  const duration = film.lengthMs || (film.runtimeMinutes ?? 0) * 60000
  const percent = duration
    ? Math.min(100, ((film.position ?? 0) * 100) / duration)
    : 0
  const detail = [
    film.year,
    film.predicted != null ? 'previsto ' + decimalText(film.predicted) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const continuing =
    !film.dismissed && (!!film.episode || (percent >= 3 && percent <= 95))
  return { detail, percent, continuing }
}

/** "7,4": one decimal with a comma, as pt-BR writes it (#2101). */
export const decimalText = (value: number) => value.toFixed(1).replace('.', ',')

/** The IMDb's Nota, "IMDb 7,4", on the web, the phone and the TV. */
export const imdbText = (rating: number) => 'IMDb ' + decimalText(rating)

/** 104 is "1h44", 120 is "2h", 45 is "45min": as the Cartaz and the film
 * page write a runtime (the engine's `durationText`). */
export function runtimeText(minutes: number) {
  const hours = Math.floor(minutes / 60)
  const rest = minutes - hours * 60
  if (!hours) return `${rest}min`
  return rest ? `${hours}h${String(rest).padStart(2, '0')}` : `${hours}h`
}

export type TitleFacts = {
  kind?: 'film' | 'show'
  year?: number | null
  seasons?: number
  runtimeMinutes?: number | null
  imdbRating?: number | null
}

/** The line under a title, in one order everywhere (#2101): "Série" for a
 * series, the year, the seasons, the runtime and the IMDb's Nota. */
export function titleFacts(film: TitleFacts) {
  return [
    film.kind === 'show' ? 'Série' : null,
    film.year,
    film.seasons
      ? film.seasons === 1
        ? '1 temporada'
        : film.seasons + ' temporadas'
      : null,
    film.runtimeMinutes ? runtimeText(film.runtimeMinutes) : null,
    film.imdbRating ? imdbText(film.imdbRating) : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** What the hero's main button says (#2101): where she stopped, as the
 * Continuar assistindo card goes on from there, else Assistir. `resume`
 * says the button starts playback instead of opening the page. */
export function heroAction(film: CardProgress) {
  if (!cardInfo(film).continuing) return { label: 'Assistir', resume: false }
  const at = film.position ? clockText(film.position) : null
  const label = film.episode
    ? ['Continuar', film.episode.code, at].filter(Boolean).join(' · ')
    : at
      ? 'Continuar de ' + at
      : 'Continuar'
  return { label, resume: true }
}

/** What a title card says to a screen reader: "Título (ano)", as the rest
 * of the app names a film, then the episode to watch and how much of it
 * she saw. */
export function cardLabel(film: CardProgress & { title: string }) {
  const { percent } = cardInfo(film)
  return [
    film.year ? `${film.title} (${film.year})` : film.title,
    film.episode?.code,
    percent > 0 && 'visto ' + Math.round(percent) + '%',
  ]
    .filter(Boolean)
    .join(', ')
}

export function withProgress<F extends { id: string }>(
  film: F,
  points: readonly (CardProgress & { id: string })[],
) {
  const point = points.find((p) => p.id === film.id)
  return point
    ? {
        ...film,
        position: point.position,
        lengthMs: point.lengthMs,
        episode: point.episode,
        dismissed: point.dismissed,
      }
    : film
}

/**
 * The rows of the home. `group` is the group's recommendation: in a group
 * it takes Para você's place, and the other rows stay the chooser's, which
 * the server already kept to the group's youngest child (#1957).
 */
export function homeRows<F extends { id: string } & CardProgress>({
  shelves,
  unfinished = [],
  group,
}: {
  shelves: readonly HomeShelf<F>[]
  unfinished?: readonly F[]
  group?: readonly F[]
}): HomeRow<F>[] {
  // Array#sort is stable: rows of one rank keep the server's order.
  const sorted = [...shelves].sort((a, b) => rank(a.slug) - rank(b.slug))
  const own = sorted.filter((shelf) => !group || shelf.slug !== 'para-voce')
  const rows: HomeRow<F>[] = [
    {
      key: 'continuar',
      title: CONTINUE_TITLE,
      films: unfinished.filter((f) => cardInfo(f).continuing),
    },
    ...(group ? [{ key: 'grupo', title: GROUP_TITLE, films: group }] : []),
    ...own.map((shelf, index) => ({
      key: shelf.slug ?? 'row-' + index,
      title: shelf.slug === 'para-voce' ? GROUP_TITLE : shelf.title,
      films: shelf.films,
    })),
  ]
  return rows
    .filter((row) => row.films.length > 0)
    .map((row) => ({
      ...row,
      films: row.films.map((f) => withProgress(f, unfinished)),
    }))
}

/** The hero: the first of Para você (the group's, in a group), else the
 * first title the home has, else none. */
export function homeHero<F>(rows: readonly HomeRow<F>[]): F | undefined {
  const lead = rows.find(
    (row) => row.key === 'grupo' || row.key === 'para-voce',
  )
  return (lead ?? rows.find((row) => row.key !== 'continuar') ?? rows[0])
    ?.films[0]
}

export type TrailerDevice = {
  /** `navigator.deviceMemory` in GB, where the browser tells it. */
  memory?: number
  /** Android's `isLowRamDevice`, or the browser's Save-Data. */
  lowMemory?: boolean
  saveData?: boolean
  reducedMotion?: boolean
}

/** Below this, a device is low on memory: a muted video behind the rows
 * costs more than it gives. */
export const TRAILER_MIN_MEMORY_GB = 4

/** Whether the hero's trailer starts by itself. Never without a trailer,
 * on a device low on memory, with Save-Data or reduced motion: there the
 * hero stays a still and "Ver trailer" starts it on request. */
export function trailerAutoplay(
  trailer: string | null | undefined,
  device: TrailerDevice,
) {
  if (!youtubeId(trailer)) return false
  if (device.lowMemory || device.saveData || device.reducedMotion) return false
  return device.memory === undefined || device.memory >= TRAILER_MIN_MEMORY_GB
}

const YOUTUBE =
  /^https:\/\/(?:www\.)?youtube\.com\/watch\?v=([\w-]{6,20})$|^https:\/\/youtu\.be\/([\w-]{6,20})$/

/** The YouTube video id of a trailer link the server sent, or null. */
export function youtubeId(trailer: string | null | undefined) {
  const match = trailer ? YOUTUBE.exec(trailer) : null
  return match ? (match[1] ?? match[2] ?? null) : null
}

/** The privacy-enhanced embed of the trailer: muted, without controls or
 * related videos, looping, inline on a phone. */
export function trailerEmbed(trailer: string | null | undefined) {
  const id = youtubeId(trailer)
  if (!id) return null
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    loop: '1',
    playlist: id,
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    disablekb: '1',
    iv_load_policy: '3',
  })
  return `https://www.youtube-nocookie.com/embed/${id}?${params}`
}
