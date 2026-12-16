// The Finder's home after "Quem está assistindo?" (#1953): a hero, the first
// of Para você, and the rows below it, in one order on the web, the phone and
// the TV. The host only draws what this decides.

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
  /** Continuar assistindo: wide stills with where she stopped. */
  wide?: boolean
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

/**
 * The rows of the home. `group` is the group's recommendation: in a group
 * it takes Para você's place, and the other rows stay the chooser's.
 */
export function homeRows<F extends { id: string }>({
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
    { key: 'continuar', title: CONTINUE_TITLE, films: unfinished, wide: true },
    ...(group ? [{ key: 'grupo', title: GROUP_TITLE, films: group }] : []),
    ...own.map((shelf, index) => ({
      key: shelf.slug ?? 'row-' + index,
      title: shelf.slug === 'para-voce' ? GROUP_TITLE : shelf.title,
      films: shelf.films,
    })),
  ]
  return rows.filter((row) => row.films.length > 0)
}

/** The hero: the first of Para você (the group's, in a group), else the
 * first title the home has, else none. */
export function homeHero<F>(rows: readonly HomeRow<F>[]): F | undefined {
  const lead = rows.find(
    (row) => row.key === 'grupo' || row.key === 'para-voce',
  )
  return (lead ?? rows.find((row) => !row.wide) ?? rows[0])?.films[0]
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
