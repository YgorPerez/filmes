// "Sagas e coleções" on a title's page (#4535), in the words the site, the
// phone and the TV share: one rail of numbered posters, with a chip for each
// saga the title is in.
import { cardLabel, type SeenMark, type TitleCard } from './title-card.ts'

/** A film in a saga, with its place in the whole of it: a child's profile,
 * which gets only some of the films, sees the same numbers. */
export type SagaFilm = TitleCard & {
  readonly place: number
  /** The page's own title. */
  readonly current?: true
}

/** A film series, a franchise or a TMDB collection, in release order. */
export type TitleSaga = {
  readonly id: string
  readonly name: string
  readonly films: readonly SagaFilm[]
}

export const SAGAS = {
  title: 'Sagas e coleções',
  /** What the chips are, for a screen reader. */
  chips: 'Escolher a saga',
  current: 'este título',
} as const

/** The section's title: the only saga's name, or what its chips are. */
export const sagaTitle = (sagas: readonly TitleSaga[]) =>
  sagas.length === 1 ? sagas[0]!.name : SAGAS.title

/** The card the rail opens at: the page's own title. */
export const sagaStart = ({ films }: TitleSaga) =>
  Math.max(
    0,
    films.findIndex(({ current }) => current),
  )

/** What stands on a poster: "3", or "3 · Este" on the page's own. */
export const sagaPlace = ({ place, current }: SagaFilm) =>
  current ? `${place} · Este` : String(place)

/** All a card says, for a screen reader. */
export const sagaCardLabel = (film: SagaFilm) =>
  [film.place, cardLabel(film), film.current && SAGAS.current]
    .filter(Boolean)
    .join(', ')

/** `film` with what she has said of the page's own title since it was read;
 * `mark` is null where she said nothing. */
export const withOwnMark = (
  { seen, ...film }: SagaFilm,
  mark: SeenMark | null,
): SagaFilm =>
  film.current
    ? { ...film, ...(mark !== null && { seen: mark }) }
    : { ...film, ...(seen !== undefined && { seen }) }
