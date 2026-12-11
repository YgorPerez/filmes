// The Sagas a Pessoa says she saw whole (#1489, #1490), as the shared
// picker (`ui/saga-picker.tsx`) takes them: each screen hands it its own
// readers, the Link da Sessão's for a guest (#1490). Nothing here imports
// the engine.

/** A saga's cover in the picker: its best-known film's poster. */
export type SagaCard = {
  id: string
  label: string
  /** Its films in the Catálogo. */
  films: number
  poster: string | null
}

/** One film of an opened saga. */
export type SagaFilmRow = {
  id: string
  title: string
  year: number | null
  /** She has a Já visto or a Nota of it already. */
  seen: boolean
  /** Its TMDB poster, for the saga's sheet (#1513); none on a post. */
  poster?: string | null
}

/** An opened saga: its films in release order. */
export type SagaChoice = {
  id: string
  label: string
  films: ReadonlyArray<SagaFilmRow>
}

/** How the picker reads: the name search and one saga's films; null when
 * it could not be read. */
export type SagaReaders = {
  /** Null asks for the best known. */
  search: (query: string | null) => Promise<ReadonlyArray<SagaCard> | null>
  films: (saga: string) => Promise<SagaChoice | null>
}

/** How many covers the picker shows, and how many a search gives. */
export const SAGA_COVERS = 12

/** Whether `value` is a Wikidata id, as a saga's is. */
export const isSagaId = (value: unknown): value is string =>
  typeof value === 'string' && /^Q\d+$/u.test(value)
