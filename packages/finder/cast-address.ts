import type { TvTitle } from './live.ts'

// Where the app's Transmitir leads (#4030): a page of the site, in Chrome, that
// casts the title from its point. It is outside the app's verified links
// (`SITE_PATHS` in app.config.ts), or Android could hand it back to the app.
// The address says what plays and nothing of who plays it.

export const CAST_PAGE = '/transmitir'

export function castPath({
  film,
  position,
  episodeId,
  season,
  episode,
}: TvTitle) {
  const search = new URLSearchParams({ titulo: film })
  if (episodeId !== undefined) {
    search.set('episodio', episodeId)
    search.set('temporada', String(season))
    search.set('numero', String(episode))
  }
  if (position !== undefined)
    search.set('ponto', String(Math.floor(position / 1000)))
  return `${CAST_PAGE}?${search.toString()}`
}

const DAY_SECONDS = 24 * 60 * 60

const titleId = (value: unknown) =>
  typeof value === 'string' && /^tt\d{7,10}$/.test(value) ? value : undefined
/** The router gives a number, and an address its text. */
const whole = (value: unknown, most: number) => {
  const text = typeof value === 'number' ? String(value) : value
  if (typeof text !== 'string' || !/^\d{1,5}$/.test(text)) return undefined
  return Number(text) <= most ? Number(text) : undefined
}

/** The title an address names; none for one it cannot read whole. A point it
 * cannot read is only left out: the server knows the last one. */
export function castTitle(
  search: Record<string, unknown>,
): TvTitle | undefined {
  const film = titleId(search.titulo)
  if (!film) return undefined
  const seconds = whole(search.ponto, DAY_SECONDS)
  const place = seconds !== undefined && { position: seconds * 1000 }
  const parts = [search.episodio, search.temporada, search.numero]
  if (parts.every((part) => part === undefined)) return { film, ...place }
  const episodeId = titleId(search.episodio)
  const season = whole(search.temporada, 99_999)
  const episode = whole(search.numero, 99_999)
  return episodeId && season !== undefined && episode !== undefined
    ? { film, episodeId, season, episode, ...place }
    : undefined
}
