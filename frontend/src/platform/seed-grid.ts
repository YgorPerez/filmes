// The Grade de sementes of Nova Sessão (#499, map #455): the engine's
// `seedGrid` and `expandSeed`, and the tiles' covers (`filmCovers`, the
// TMDB poster only: the whole public card asked the Ficha técnica of 24
// films one by one, #888). The grid comes without its covers, which the
// form asks for apart, a few at a time, so the titles show while TMDB
// answers (#1507); the 3 tiles a pick opens come with theirs. The tile
// keeps the Catálogo's title, the Título brasileiro (TMDB's pt-BR title
// among its sources, #468). Server only.

import {
  expandSeed,
  filmCovers,
  seedGrid,
  type Engine,
  type SeedGridFilters,
  type SeedTile,
} from '@filmes/engine'

/** A tile as the grid draws it. */
export type GridTile = {
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly poster: string | null
  /** No Presente has seen it ("novo pra vocês"). */
  readonly newToThem: boolean
}

/** The grid's tiles, or a refusal (a Presente the engine does not know,
 * the engine down): the grid then stays out of the form. */
export type SeedAnswer =
  | { readonly tiles: ReadonlyArray<GridTile>; readonly maxPicks: number }
  | { readonly refused: true }

export type SeedExpansionAnswer =
  | { readonly tiles: ReadonlyArray<GridTile> }
  | { readonly refused: true }

const REFUSED = { refused: true } as const

/** Logs an engine failure that is not the Dono's request. */
const logFailure = ({ code, message }: { code: string; message: string }) => {
  if (code !== 'invalid_usage') console.error(`engine: ${code}: ${message}`)
}

/** A tile as the grid draws it, with the cover `poster`. */
const gridTile = (tile: SeedTile, poster: string | null): GridTile => ({
  id: tile.id,
  title: tile.title,
  year: tile.year,
  poster,
  newToThem: tile.newToThem,
})

/** The films' covers, at the size a tile draws them: null for a film with
 * none, and for all of them when TMDB is out of reach. */
export async function seedCovers(
  run: Engine['run'],
  films: ReadonlyArray<string>,
): Promise<Record<string, string | null>> {
  const covers = await run(filmCovers({ films }))
  const posters = covers.exitCode === 0 ? covers.output : {}
  return Object.fromEntries(
    films.map((id) => [id, posters[id]?.replace('/w185/', '/w342/') ?? null]),
  )
}

/** The tiles with their covers; a tile with no cover keeps its title. */
async function withCovers(
  run: Engine['run'],
  tiles: ReadonlyArray<SeedTile>,
): Promise<GridTile[]> {
  const posters = await seedCovers(
    run,
    tiles.map((tile) => tile.id),
  )
  return tiles.map((tile) => gridTile(tile, posters[tile.id] ?? null))
}

/** The grid for the Presentes, the picked tiles first, without the covers
 * (`seedCovers`). */
export async function seedTiles(
  run: Engine['run'],
  request: {
    attendees: readonly string[]
    picked?: readonly string[]
    kind?: 'show'
    /** The filters over the grid (#1582). */
    filters?: SeedGridFilters
  },
): Promise<SeedAnswer> {
  const outcome = await run(seedGrid(request))
  if (outcome.exitCode !== 0) {
    logFailure(outcome.output.error)
    return REFUSED
  }
  const { tiles, maxPicks } = outcome.output
  return { tiles: tiles.map((tile) => gridTile(tile, null)), maxPicks }
}

/** The 3 tiles a picked tile opens, right after it. */
export async function seedExpansion(
  run: Engine['run'],
  request: {
    attendees: readonly string[]
    filmId: string
    shown: readonly string[]
    kind?: 'show'
  },
): Promise<SeedExpansionAnswer> {
  const outcome = await run(expandSeed(request))
  if (outcome.exitCode !== 0) {
    logFailure(outcome.output.error)
    return REFUSED
  }
  return { tiles: await withCovers(run, outcome.output) }
}
