import { Effect } from 'effect'
import { allowedTitles, type ChildLimit } from '../households/child-limit.ts'
import type { Person } from '../people/Person.ts'
import { RestartStore } from '../runtime/RestartStore.ts'
import { Run } from '../runtime/Run.ts'
import { readerTitleNames } from '../sqlite/Sqlite.ts'
import {
  choicesOf,
  currentShelves,
  firstShelfPages,
  type KeptHome,
  sessionFilmsNow,
  ShelfCache,
  withinLimit,
} from './shelves.ts'
import { stillFitting } from './still-fitting.ts'

// The last home made today for a Pessoa and an age limit (#5151). Any change of her taste makes it old, and a new one
// takes the VPS 4 to 20 s, so it answers meanwhile, through the current Fatos and the current limit. It is never one of
// another person, limit or day, nor of before she changed how the app chooses for her or the names she reads: no filter
// makes those hers, and then she waits.

/** Her home as it was made: `whose` has one at a time. */
export const keepAsLast = Effect.fnUntraced(function* (
  whose: string,
  person: string,
  { choices, shows }: Pick<KeptHome, 'choices' | 'shows'>,
) {
  const { today } = yield* Run
  const cache = yield* ShelfCache
  const shelves = cache.of(person, today)
  if (shelves !== undefined)
    cache.keepLast(whose, today, { choices, shows, shelves })
})

const keptToday = Effect.fnUntraced(function* (whose: string) {
  const { today } = yield* Run
  const cache = yield* ShelfCache
  const inMemory = cache.lastHome(whose, today)
  if (inMemory !== undefined) return inMemory
  const before = yield* (yield* RestartStore).lastHome(today, whose)
  if (before === undefined) return undefined
  const home = before as KeptHome
  cache.keepLast(whose, today, home)
  return home
})

/** The rows of her last home that fit her now, within `limit`; undefined when
 * there is none to serve. */
export const lastHome = Effect.fnUntraced(function* (
  whose: string,
  viewer: Person,
  limit: ChildLimit | null | undefined,
) {
  const home = yield* keptToday(whose)
  const choices = choicesOf(viewer, yield* readerTitleNames)
  if (home?.choices !== choices || home.shelves?.choices !== choices)
    return undefined
  const person = viewer.slug
  const now = yield* currentShelves(
    home.shelves.shelves,
    yield* sessionFilmsNow(person),
  )
  const { shelves } = firstShelfPages(
    limit ? yield* withinLimit(now, limit) : now,
  )
  const [row] = yield* stillFitting(person, [
    { key: 'shows', films: home.shows },
  ])
  const fitting = row?.films ?? []
  const allowed =
    limit &&
    (yield* allowedTitles(
      fitting.map((show) => show.id),
      limit.maxRating,
    ))
  const shows = allowed ? fitting.filter(({ id }) => allowed.has(id)) : fitting
  return shelves.length + shows.length > 0 ? { shows, shelves } : undefined
})
