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

/** The checked films (`filme`), each with its Nota (`nota-<id>`) when one
 * was chosen. */
export function checkedSagaFilms(form: FormData): SeenFilm[] {
  return form
    .getAll('filme')
    .filter((film): film is string => typeof film === 'string')
    .map((film) => {
      const rating = form.get(`nota-${film}`)
      return typeof rating === 'string' && rating !== ''
        ? { film, rating: Number(rating) }
        : { film }
    })
}
