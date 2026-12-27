import { oneOf } from './form-fields'

// A page that marks episodes: what it reads from its query. The route's `validateSearch` reads this, so it loads on every page
// (docs/agents/frontend.md): keep forms, their parsers and server functions out of here.

export const EPISODE = /^tt\d+$/

const RESULTS = ['marcado', 'desfeito', 'recusado', 'avaliado'] as const

/** The query's part a page with the list keeps (`validateSearch`); every key optional, so a link to the page needs none. */
export type ShowSearch = {
  serie?: string
  resultado?: (typeof RESULTS)[number]
  recibo?: string
  marcados?: string
  /** The season the page opens at (#4085). */
  temporada?: number
}

/** A season's number, 1 and up. */
const seasonNumber = (value: unknown) => {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 && number < 1000
    ? number
    : undefined
}

export const showSearch = (search: Record<string, unknown>): ShowSearch => ({
  serie:
    typeof search.serie === 'string' && EPISODE.test(search.serie)
      ? search.serie
      : undefined,
  resultado: oneOf(
    RESULTS,
    typeof search.resultado === 'string' ? search.resultado : undefined,
  ),
  recibo:
    typeof search.recibo === 'string' && /^[a-f0-9]{64}$/.test(search.recibo)
      ? search.recibo
      : undefined,
  marcados:
    typeof search.marcados === 'string' &&
    /^(?:tt\d+(?:,tt\d+)*)?$/.test(search.marcados)
      ? search.marcados
      : undefined,
  temporada: seasonNumber(search.temporada),
})
