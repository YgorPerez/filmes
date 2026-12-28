import type { ListedWatch, ServiceEntry } from './service-list.ts'
import { sameWatch } from './service-titles.ts'

// One thing a service says of one title of hers (#4232): a watch, a Nota or a state, in the service's own numbers
// (`simkl:444 watched 1 3`), so that it can be told apart in a title with no place in the Catálogo too.

/** The name of a fact of the title `key`; of an Episódio with its `watch`. */
export const factOf = (
  key: string,
  field: 'watched' | 'rated' | 'state',
  watch?: Pick<ListedWatch, 'season' | 'number'>,
) =>
  watch === undefined || watch.number === null
    ? `${key} ${field}`
    : `${key} ${field} ${watch.season} ${watch.number}`

/** The entry with only the facts `keep` takes; undefined with none. */
export function pick(
  entry: ServiceEntry,
  keep: (fact: string) => boolean,
): ServiceEntry | undefined {
  const { rating, exact, ratedAt, state, stateAt, watched, ...title } = entry
  const { key } = entry
  const own = {
    ...title,
    watched: watched.flatMap((watch): ListedWatch[] => {
      const { rating: score, ratedAt: on, ratingOnly, last, ...seen } = watch
      const rated =
        score !== undefined && keep(factOf(key, 'rated', watch))
          ? { rating: score, ...(on !== undefined && { ratedAt: on }) }
          : null
      if (!ratingOnly && keep(factOf(key, 'watched', watch)))
        return [{ ...seen, ...(last !== undefined && { last }), ...rated }]
      return rated ? [{ ...seen, at: null, ...rated, ratingOnly: true }] : []
    }),
    ...(rating !== undefined &&
      keep(factOf(key, 'rated')) && {
        rating,
        ...(exact !== undefined && { exact }),
        ...(ratedAt !== undefined && { ratedAt }),
      }),
    ...(state !== undefined &&
      keep(factOf(key, 'state')) && {
        state,
        ...(stateAt !== undefined && { stateAt }),
      }),
  }
  return own.watched.length > 0 || 'rating' in own || 'state' in own
    ? own
    : undefined
}

/** Every fact of the entry. */
export function factsOf(entry: ServiceEntry | undefined) {
  const facts = new Set<string>()
  if (entry)
    pick(entry, (fact) => {
      facts.add(fact)
      return true
    })
  return facts
}

/** What the account has of a title and what the Finder keeps of it, as one
 * entry. They have no fact in common. */
export function joined(
  has: ServiceEntry | undefined,
  kept: ServiceEntry,
): ServiceEntry {
  if (has === undefined) return kept
  const watched = has.watched.map((watch): ListedWatch => {
    const other = kept.watched.find((one) => sameWatch(one, watch))
    if (other === undefined) return watch
    const [seen, rated] = watch.ratingOnly ? [other, watch] : [watch, other]
    const { rating, ratedAt } = rated
    return {
      ...seen,
      ...(rating !== undefined && { rating }),
      ...(ratedAt !== undefined && { ratedAt }),
    }
  })
  return {
    ...has,
    ...(kept.rating !== undefined && { rating: kept.rating }),
    ...(kept.exact !== undefined && { exact: kept.exact }),
    ...(kept.ratedAt !== undefined && { ratedAt: kept.ratedAt }),
    ...(kept.state !== undefined && { state: kept.state }),
    ...(kept.stateAt !== undefined && { stateAt: kept.stateAt }),
    ...(kept.dates !== undefined && { dates: kept.dates }),
    watched: [
      ...watched,
      ...kept.watched.filter(
        (one) => !has.watched.some((watch) => sameWatch(one, watch)),
      ),
    ],
  }
}
