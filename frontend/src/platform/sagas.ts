import type { LinkSagaInput } from '#/content/taste-inputs'
import {
  filmCovers,
  sagaFilms,
  sagas,
  type Engine,
  type SeenFilm,
} from '@filmes/engine'
import { SAGA_COVERS, type SagaCard, type SagaChoice } from '#/content/sagas'
import { logEngineError } from './engine'

export async function sagaCards(
  engine: Engine,
  query: string | null,
): Promise<SagaCard[] | null> {
  const found = await engine.run(
    sagas({ ...(query && { query }), limit: SAGA_COVERS }),
  )
  if (found.exitCode !== 0) {
    if (found.output.error.code !== 'invalid_usage') logEngineError(found)
    return null
  }
  const list = found.output.sagas
  const firsts = list.flatMap((s) => s.covers.slice(0, 1))
  const covers = await engine.run(filmCovers({ films: firsts }))
  const posters = covers.exitCode === 0 ? covers.output : {}
  return list.map((s) => ({
    id: s.id,
    label: s.label,
    films: s.films,
    poster: (s.covers[0] && posters[s.covers[0]]) ?? null,
  }))
}

export async function sagaChoice(
  engine: Engine,
  saga: string,
  person: string,
): Promise<SagaChoice | null> {
  const read = await engine.run(sagaFilms({ saga, person }))
  if (read.exitCode !== 0) {
    if (read.output.error.code !== 'unknown_target') logEngineError(read)
    return null
  }
  const { id, label, films } = read.output
  return { id, label, films }
}

/** `sagaChoice` with each film's poster, for the sheet that shows the
 * saga's covers (#1513). */
export async function sagaSheetChoice(
  engine: Engine,
  saga: string,
  person: string,
): Promise<SagaChoice | null> {
  const choice = await sagaChoice(engine, saga, person)
  if (choice === null) return null
  const covers = await engine.run(
    filmCovers({ films: choice.films.map((film) => film.id) }),
  )
  const posters = covers.exitCode === 0 ? covers.output : {}
  return {
    ...choice,
    films: choice.films.map((film) => ({
      ...film,
      poster: posters[film.id] ?? null,
    })),
  }
}

/** The checked films (`filme`), each with its Nota (`nota-<id>`) when one
 * was chosen. */
export function checkedSagaFilms(form: LinkSagaInput): SeenFilm[] {
  return form.films.map((film) => {
    const rating = form.ratings[`nota-${film}`]?.[0]
    return rating !== undefined && rating !== ''
      ? { film, rating: Number(rating) }
      : { film }
  })
}
