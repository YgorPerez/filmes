import type { MutationFields } from '#/content/form-fields'
// What the Quem já viu? grid posts (#543): each marked film as `filme`
// with its Nota in `nota-<id>`, and a marked saga's films as
// `saga-filme`. A single film goes with its Nota only (#1542); a saga is
// marked whole, its Nota optional (#1491). Shared by the grid and the
// server, so nothing here imports the engine.

/** The field of a marked saga's film. */
export const SAGA_FILM_FIELD = 'saga-filme'

/** A Nota of 1 to 10, or undefined. */
const ratingOf = (value: unknown): number | undefined => {
  if (typeof value !== 'string' || !/^(?:[1-9]|10)$/.test(value))
    return undefined
  return Number(value)
}

/** The films to record: each single film with its Nota (one without is
 * dropped), then each saga film, with the Nota it was given, if any. */
export function seenCheckFilms(
  form: MutationFields,
): { film: string; rating?: number }[] {
  const ids = (name: string) =>
    form.getAll(name).filter((v): v is string => typeof v === 'string')
  const single = ids('filme').flatMap((film) => {
    const rating = ratingOf(form.get(`nota-${film}`))
    return rating === undefined ? [] : [{ film, rating }]
  })
  const taken = new Set(single.map((f) => f.film))
  const sagas = ids(SAGA_FILM_FIELD)
    .filter((film) => !taken.has(film))
    .map((film) => {
      const rating = ratingOf(form.get(`nota-${film}`))
      return rating === undefined ? { film } : { film, rating }
    })
  return [...single, ...sagas]
}
