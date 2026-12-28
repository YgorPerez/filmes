import {
  filmTileMeta,
  personSeenElsewhereOf,
  personSeenOf,
  personWatchlistOf,
  showStates,
  type Engine,
  type Outcome,
  type ShowState,
} from '@filmes/engine'
import type {
  CardPrediction,
  SeenMark,
  TitleCard,
} from '@filmes/finder/title-card'
import { ownSourceText } from '#/ui/account-labels'
import { FILM_ACTIONS } from '#/ui/film-declared'
import { playbackFractions } from './playback-fractions'

// The title card's view model (#2151, ADR 0017): the one place the server
// says what a poster shows. The web's Explorar, the app's Explorar, search
// and shelves read what this builds, so the web, the phone and the TV draw
// the same facts. Server only.

/** A visitor's progress in the titles: none. */
const NO_PROGRESS: Readonly<Record<string, number>> = {}

/** The lists a visitor's titles are on: none. */
const NO_LISTS: Readonly<Record<string, string>> = {}

/** A visitor's Já vi of the titles: none. */
const NO_MARKS: Readonly<Record<string, SeenMark>> = {}

/** Where a visitor's Já vistos came from: nowhere. */
const NO_SOURCES: Readonly<Record<string, readonly string[]>> = {}

/** Which list of hers each title is on, in one read (#2841); none when the
 * engine refused, as with her Já vi. */
async function listsOf(engine: Engine, person: string, films: string[]) {
  const lists = await engine.run(personWatchlistOf({ person, films }), {
    owner: person,
  })
  return lists.exitCode === 0 ? lists.output : NO_LISTS
}

/** Her Já vi of each title; none when the engine refused. */
async function seenOf(
  engine: Engine,
  person: string,
  films: string[],
): Promise<Readonly<Record<string, SeenMark>>> {
  const seen = await engine.run(personSeenOf({ person, films }), {
    owner: person,
  })
  return seen.exitCode === 0 ? seen.output : {}
}

/** What an import or a Sessão that saw `film` for her is called. */
export const seenElsewhereText = (sources: readonly string[] = []) =>
  sources.length > 0
    ? FILM_ACTIONS.seenElsewhere(
        sources.map((from) => ownSourceText(from) ?? from),
      )
    : null

/** Why Não vi cannot take her Já vi off, of the titles where it cannot
 * (#3789): the app's cards offer it without asking first. */
async function elsewhereOf(
  engine: Engine,
  person: string,
  films: string[],
): Promise<Readonly<Record<string, readonly string[]>>> {
  const found = await engine.run(personSeenElsewhereOf({ person, films }), {
    owner: person,
  })
  return found.exitCode === 0 ? found.output : {}
}

/** A visitor's Pausado and Larguei: none. */
const NO_STATES: ReadonlyMap<string, ShowState> = new Map()

/** The séries she paused or left (#4190); none when the engine refused, as
 * with her Já vi. */
async function statesOf(engine: Engine, person: string) {
  const stated = await engine.run(showStates({ person }), { owner: person })
  if (stated.exitCode !== 0) return NO_STATES
  return new Map(stated.output.shows.map(({ show, state }) => [show, state]))
}

/** The Catálogo's facts of a card, without the poster. */
type Known = {
  readonly kind: 'film' | 'show'
  readonly anime?: true
  readonly title: string
  readonly secondTitle?: string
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
 * them: her Já vi, her list and how much she played; a visitor (`person` null) gets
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
  const [tiles, marks, elsewhere, lists, fractions, states] = await Promise.all(
    [
      engine.run(filmTileMeta(ids), owner),
      person === null ? NO_MARKS : seenOf(engine, person, ids),
      person === null ? NO_SOURCES : elsewhereOf(engine, person, ids),
      person === null ? NO_LISTS : listsOf(engine, person, ids),
      person === null ? NO_PROGRESS : playbackFractions(engine, person, ids),
      person === null ? NO_STATES : statesOf(engine, person),
    ],
  )
  if (tiles.exitCode !== 0) log?.(tiles)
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
        anime: tile.anime,
        year: tile.year,
        runtimeMinutes: tileOf.get(id)?.runtimeMinutes,
        seasonCount: tileOf.get(id)?.seasonCount,
        originalTitle: originalTitle === tile.title ? null : originalTitle,
        secondTitle: tile.secondTitle,
        poster: tileOf.get(id)?.poster,
        imdbRating: tile.imdbRating,
        seen: marks[id],
        seenElsewhere: seenElsewhereText(elsewhere[id]),
        watchlist: lists[id],
        state: states.get(id),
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

/** `films` with her Já vi, the list of hers each is on and her Pausado or
 * Larguei, and nothing else of the card: for the rows that keep their own facts, Continuar assistindo
 * and the group's Recomendação (#2841), whose menu marks them too (#2968). */
export async function withMarks<F extends { id: string }>(
  engine: Engine,
  person: string,
  films: readonly F[],
): Promise<
  (F & Pick<TitleCard, 'watchlist' | 'seen' | 'seenElsewhere' | 'state'>)[]
> {
  const ids = [...new Set(films.map((film) => film.id))]
  if (!ids.length) return []
  const [lists, marks, elsewhere, states] = await Promise.all([
    listsOf(engine, person, ids),
    seenOf(engine, person, ids),
    elsewhereOf(engine, person, ids),
    statesOf(engine, person),
  ])
  return films.map((film) => ({
    ...film,
    ...present({
      watchlist: lists[film.id],
      state: states.get(film.id),
      seen: marks[film.id],
      seenElsewhere: seenElsewhereText(elsewhere[film.id]),
    }),
  }))
}
