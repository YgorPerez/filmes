import type { SeenCheckFilm, SeenCheckSaga } from '@filmes/engine'

type Tile =
  | { kind: 'film'; film: SeenCheckFilm }
  | { kind: 'saga'; saga: SeenCheckSaga; cover: SeenCheckFilm }

/** The grid's tiles in order: a film, or the saga cover in the place of
 * its first film there; its other films go under the cover. */
export function gridTiles(
  films: ReadonlyArray<SeenCheckFilm>,
  sagas: ReadonlyArray<SeenCheckSaga>,
): Tile[] {
  const sagaOf = new Map(
    sagas.flatMap((saga) => saga.listed.map((id) => [id, saga] as const)),
  )
  const shown = new Set<string>()
  return films.flatMap((film): Tile[] => {
    const saga = sagaOf.get(film.id)
    if (saga === undefined) return [{ kind: 'film', film }]
    if (shown.has(saga.id)) return []
    shown.add(saga.id)
    return [{ kind: 'saga', saga, cover: film }]
  })
}
