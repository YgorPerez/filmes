import type { Billboard, BillboardDropped } from '@filmes/engine'

// What "Refeito" counts (#1092): since the version the Dono's own reply
// answered, not only since the version before this one. Two Donas who
// send at once make two versions; each, back on the Cartaz, sees all that
// changed since the list she answered.

export type Redone = {
  /** How many films of her list are gone. */
  readonly left: number
  /** Why each one left, where a version says it, in her list's order. */
  readonly dropped: ReadonlyArray<BillboardDropped>
  /** How many films came in. */
  readonly arrived: number
}

/** Nothing changed: her reply made no new version (#1286). */
const UNCHANGED: Redone = { left: 0, dropped: [], arrived: 0 }

/** What changed since version `since` (the one she replied to); without
 * it, or when it is the version before, what this version changed. When
 * it is this very version ("Enviar assim", a comment that redid nothing),
 * nothing did: the Refeito of the last redo is not said again (#1286). */
export const redoneSince = (billboard: Billboard, since?: number): Redone => {
  if (since !== undefined && since >= billboard.version) return UNCHANGED
  const earlier = billboard.earlier ?? []
  const base =
    since === undefined || since >= billboard.version - 1
      ? undefined
      : earlier.find((v) => v.version === since)
  if (!base)
    return {
      left: billboard.dropped.length,
      dropped: billboard.dropped,
      arrived: billboard.films.filter((film) => film.new).length,
    }
  const now = new Set(billboard.films.map((film) => film.id))
  const before = new Set(base.films)
  // The later drop of a film says why it left last.
  const why = new Map(
    [
      ...earlier
        .filter((v) => v.version > base.version)
        .flatMap((v) => v.dropped),
      ...billboard.dropped,
    ].map((drop) => [drop.id, drop]),
  )
  const gone = base.films.filter((id) => !now.has(id))
  return {
    left: gone.length,
    dropped: gone.flatMap((id) => why.get(id) ?? []),
    arrived: billboard.films.filter((film) => !before.has(film.id)).length,
  }
}
