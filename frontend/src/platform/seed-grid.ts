// The Grade de sementes of Nova Sessão (#499, map #455): the engine's
// `seedGrid` and `expandSeed`, each tile with the cover of its public card
// (`filmCards`). Server only.

import {
  expandSeed,
  filmCards,
  seedGrid,
  type Engine,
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

/** The tiles with their covers; a tile keeps its title without a card. */
async function withCovers(
  run: Engine['run'],
  tiles: ReadonlyArray<SeedTile>,
): Promise<GridTile[]> {
  const cards = await run(filmCards(tiles.map((tile) => tile.id)))
  const byId = new Map(
    cards.exitCode === 0 ? cards.output.map((card) => [card.id, card]) : [],
  )
  return tiles.map((tile) => {
    const card = byId.get(tile.id)
    return {
      id: tile.id,
      title: card?.title ?? tile.title,
      year: tile.year,
      poster: card?.poster ?? null,
      newToThem: tile.newToThem,
    }
  })
}

/** The grid for the Presentes, the picked tiles first. */
export async function seedTiles(
  run: Engine['run'],
  request: {
    attendees: readonly string[]
    picked?: readonly string[]
    kind?: 'show'
  },
): Promise<SeedAnswer> {
  const outcome = await run(seedGrid(request))
  if (outcome.exitCode !== 0) {
    logFailure(outcome.output.error)
    return REFUSED
  }
  const { tiles, maxPicks } = outcome.output
  return { tiles: await withCovers(run, tiles), maxPicks }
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
