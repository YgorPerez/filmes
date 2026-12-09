// The Dica's address (#1179): `/dica`, with what she tapped so far in the
// query, one step each: `tipo` (filme or serie), `clima` (a Clima's name or
// `tanto-faz`) and `onde` (`tanto-faz`, `casa:<slug>` or a service's TMDB
// id). With the three, the page shows a film; `fora` carries the films
// "Outra" already gave in this visit, so none repeats. Client-safe.

export const TIP_PATH = '/dica'

/** "Tanto faz", for the Clima and for where. */
export const ANY = 'tanto-faz'

export type TipSearch = {
  tipo?: 'filme' | 'serie'
  clima?: string
  onde?: string
  fora?: string
}

const WHERE = /^(?:tanto-faz|casa:[a-z0-9]+(?:-[a-z0-9]+)*|[1-9]\d{0,6})$/
const DRAWN = /^tt\d+(?:,tt\d+)*$/

const text = (value: unknown, max: number) =>
  typeof value === 'string' && value !== '' && value.length <= max
    ? value
    : undefined

/** The page's query, each part only in its own shape. A number the router
 * parsed out of `?onde=8` counts as its text. */
export function tipSearch(search: Record<string, unknown>): TipSearch {
  const where = text(
    typeof search.onde === 'number' ? String(search.onde) : search.onde,
    80,
  )
  const drawn = text(search.fora, 400)
  return {
    tipo:
      search.tipo === 'filme' || search.tipo === 'serie'
        ? search.tipo
        : undefined,
    clima: text(search.clima, 40),
    onde: where !== undefined && WHERE.test(where) ? where : undefined,
    fora: drawn !== undefined && DRAWN.test(drawn) ? drawn : undefined,
  }
}

/** The page with `search`'s choices. */
export function tipPath(search: TipSearch = {}): string {
  const query = new URLSearchParams()
  for (const key of ['tipo', 'clima', 'onde', 'fora'] as const) {
    const value = search[key]
    if (value !== undefined) query.set(key, value)
  }
  const tail = query.toString()
  return tail === '' ? TIP_PATH : `${TIP_PATH}?${tail}`
}

/** The films "Outra" already gave. */
export const drawnFilms = (search: TipSearch): string[] =>
  search.fora === undefined ? [] : search.fora.split(',')

/** Where the Dica is, as the engine takes it; null for "tanto faz" or
 * nothing chosen. */
export function tipWhere(
  where: string | undefined,
): { household: string } | { service: number } | null {
  if (where === undefined || where === ANY) return null
  return where.startsWith('casa:')
    ? { household: where.slice('casa:'.length) }
    : { service: Number(where) }
}
