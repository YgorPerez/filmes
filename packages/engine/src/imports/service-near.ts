import type {
  ServiceChange,
  ServiceRead,
  ServiceTitle,
} from '../sources/connected-service.ts'

// What a read says of one title, without going through all of it: an account has tens of thousands of changes, and each
// row of the agreement asks. It gives whatever has a number in common, in the order of the read; whether it is the same
// title is for who asks.

type Numbers = Pick<ServiceTitle, 'ids'>

const indexOf = (titles: readonly Numbers[]) => {
  const places = new Map<string, number[]>()
  for (const [place, { ids }] of titles.entries())
    for (const [base, id] of Object.entries(ids)) {
      const number = `${base}:${id}`
      const known = places.get(number)
      if (known) known.push(place)
      else places.set(number, [place])
    }
  return places
}

const indexes = new WeakMap<object, ReturnType<typeof indexOf>>()

const near = <T extends object>(
  all: readonly T[],
  numbersOf: (one: T) => Numbers,
  titles: readonly Numbers[],
): readonly T[] => {
  const index = indexes.get(all) ?? indexOf(all.map(numbersOf))
  indexes.set(all, index)
  const lists = titles.flatMap(({ ids }) =>
    Object.entries(ids).flatMap(([base, id]) => [
      index.get(`${base}:${id}`) ?? [],
    ]),
  )
  const places =
    lists.length === 1
      ? lists[0]!
      : [...new Set(lists.flat())].toSorted((a, b) => a - b)
  return places.map((place) => all[place]!)
}

const kept = new WeakMap<object, ReadonlySet<string>>()

/** Whether the read keeps the title back: what it has there is not known. */
export const isWithheld = (
  { withheld = [] }: Pick<ServiceRead, 'withheld'>,
  { ids }: Numbers,
) => {
  if (withheld.length === 0) return false
  const all = kept.get(withheld) ?? new Set(withheld)
  kept.set(withheld, all)
  return Object.entries(ids).some(([base, id]) => all.has(`${base}:${id}`))
}

/** The changes of the read that may be of one of the titles. */
export const changesNear = (
  { changes }: Pick<ServiceRead, 'changes'>,
  ...titles: readonly Numbers[]
) => near<ServiceChange>(changes, ({ title }) => title, titles)

/** The titles the read has whole that may be this one. */
export const completeNear = (
  { complete = [] }: Pick<ServiceRead, 'complete'>,
  title: Numbers,
) => (complete.length === 0 ? [] : near(complete, (one) => one, [title]))
