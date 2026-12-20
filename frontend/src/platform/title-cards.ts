import {
  filmTileMeta,
  personSeenOf,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import type { CardPrediction, TitleCard } from '@filmes/finder/title-card'
import { playbackFractions } from './playback-fractions'

// The title card's view model (#2151, ADR 0017): the one place the server
// says what a poster shows. The web's Explorar, the app's Explorar, search
// and shelves read what this builds, so the web, the phone and the TV draw
// the same facts. Server only.

/** A visitor's progress in the titles: none. */
const NO_PROGRESS: Readonly<Record<string, number>> = {}

/** The Catálogo's facts of a card, without the poster. */
type Known = {
  readonly kind: 'film' | 'show'
  readonly title: string
  readonly year: number | null
  readonly imdbRating: number | null
}

/** A title a page lists, her Nota prevista where the page computed one,
 * and what the page already read of it (`known`), which the card shows
 * without a poster when the tile metadata cannot be read. */
export type CardSource = {
  readonly id: string
  readonly originalTitle?: string | null
  readonly predicted?: CardPrediction
  readonly known?: Known
}

/** What says why the engine refused the tile metadata. */
type Log = (outcome: Exclude<Outcome<never>, { exitCode: 0 }>) => void

/** The cards of `titles`, in their order, as the Pessoa `person` sees
 * them: her Já vi and how much she played; a visitor (`person` null) gets
 * the Catálogo's facts alone. A title out of the Catálogo is left out, and
 * so is one with nothing `known` when the tile metadata failed (`log`
 * says why). */
export async function titleCards(
  engine: Engine,
  person: string | null,
  titles: readonly CardSource[],
  log?: Log,
): Promise<TitleCard[]> {
  const ids = [...new Set(titles.map((title) => title.id))]
  const owner = person === null ? {} : { owner: person }
  const [tiles, seen, fractions] = await Promise.all([
    engine.run(filmTileMeta(ids), owner),
    person === null
      ? null
      : engine.run(personSeenOf({ person, films: ids }), owner),
    person === null ? NO_PROGRESS : playbackFractions(engine, person, ids),
  ])
  if (tiles.exitCode !== 0) log?.(tiles)
  const marks = seen?.exitCode === 0 ? seen.output : {}
  const tileOf = new Map(
    tiles.exitCode === 0 ? tiles.output.map((tile) => [tile.id, tile]) : [],
  )
  return titles.flatMap(({ id, predicted, known, originalTitle }) => {
    const tile = tiles.exitCode === 0 ? tileOf.get(id) : known
    if (!tile) return []
    const card: TitleCard = {
      id,
      title: tile.title,
      ...present({
        kind: tile.kind === 'show' ? ('show' as const) : null,
        year: tile.year,
        runtimeMinutes: tileOf.get(id)?.runtimeMinutes,
        seasonCount: tileOf.get(id)?.seasonCount,
        originalTitle: originalTitle === tile.title ? null : originalTitle,
        poster: tileOf.get(id)?.poster,
        imdbRating: tile.imdbRating,
        seen: marks[id],
        predicted,
        progress: fractions[id],
      }),
    }
    return [card]
  })
}

/** `fields` without the ones that are null or absent: a card leaves out
 * what a title lacks, so the cards of a page stay light. */
function present<T extends object>(fields: T) {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value != null),
  ) as { [K in keyof T]?: NonNullable<T[K]> }
}

/** `films` with each one's card laid over it: what the app's shelves and
 * search send, which keep their own extra facts (the synopsis, the
 * backdrop, where she stopped) beside the card's. */
export async function withTitleCards<F extends { id: string }>(
  engine: Engine,
  person: string,
  films: readonly (F & { predicted?: CardPrediction })[],
): Promise<(F & Partial<TitleCard>)[]> {
  const cards = await titleCards(engine, person, films)
  const cardOf = new Map(cards.map((card) => [card.id, card]))
  return films.map((film) => ({ ...film, ...cardOf.get(film.id) }))
}
