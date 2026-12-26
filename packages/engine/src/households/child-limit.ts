import { Effect } from 'effect'
import {
  AGE_RATING_SQL,
  CLASSIND_BADGES,
  CLASSIND_PROPERTIES,
  ratingAge,
  type ClassIndRating,
} from '../catalog/credits.ts'
import { youngestChild } from '../people/people.ts'
import { childAgeOn, type Person } from '../people/Person.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'

// A child profile in the Finder (#1957): a Pessoa who is a child today (`birth_year:`, #1116) shows "Infantil", and
// the Finder only shows and plays what the age's "Classificação até" allows, the Galeria's filter (#1102): the
// stored part of the `child` chain, ClassInd first, the adult title and the title with no rating out. In a group, the
// youngest child counts. One test, `AGE_RATING_SQL`, for the shelves, the search, the filters and playback, so a
// title the screen shows is never one playback refuses.

/** The ClassInd badge a child of `age` may see: the highest at or under
 * her age, L under 10. */
const badgeForAge = (age: number): ClassIndRating =>
  CLASSIND_BADGES.findLast((badge) => ratingAge(badge) <= age) ?? 'L'

/** A child profile's limit: her age and the badge it allows. */
export interface ChildLimit {
  readonly age: number
  readonly maxRating: ClassIndRating
}

const limitOf = (age: number): ChildLimit => ({
  age,
  maxRating: badgeForAge(age),
})

/** Her limit today, or null for a Dono or a grown-up. */
export const profileLimit = (
  person: Pick<Person, 'owner' | 'birthYear'>,
  today: string,
): ChildLimit | null => {
  if (person.owner) return null
  const age = childAgeOn(person.birthYear, today)
  return age === null ? null : limitOf(age)
}

/** The youngest child's limit among `people`; null with no child. */
export const groupLimit = (people: ReadonlyArray<string>) =>
  Effect.map(youngestChild(people), (child) => child && limitOf(child.age))

/** The milder badge of two, as a "Classificação até" the request already
 * had would be narrowed by the child's. */
export const stricterRating = (
  a: ClassIndRating | undefined,
  b: ClassIndRating,
): ClassIndRating =>
  a !== undefined && CLASSIND_BADGES.indexOf(a) < CLASSIND_BADGES.indexOf(b)
    ? a
    : b

/** The ids among `ids` that `rating` allows. */
export const allowedTitles = (
  ids: ReadonlyArray<string>,
  rating: ClassIndRating,
) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT f.id FROM filmes f
           WHERE f.id IN (SELECT value FROM json_each(?)) AND ${AGE_RATING_SQL}`,
          JSON.stringify(ids),
          ...CLASSIND_PROPERTIES,
          ratingAge(rating),
        ),
        (rows) => new Set(rows.map((row) => text(row, 'id'))),
      ),
    ),
  )

/** The ids among `ids` the youngest child among `people` may not see (#3677):
 * an episode goes by its show, and a title the Catálogo lacks is out. None
 * with no child. */
export const titlesOverLimit = (
  people: ReadonlyArray<string>,
  ids: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const limit = yield* groupLimit(people)
    if (!limit || !ids.length) return []
    const shows = yield* Effect.flatMap(Sqlite, (sqlite) =>
      sqlite.read((db) =>
        db.all(
          `SELECT id, serie_id FROM episodios
           WHERE id IN (SELECT value FROM json_each(?))`,
          JSON.stringify(ids),
        ),
      ),
    )
    const showOf = new Map(
      shows.map((row) => [text(row, 'id'), text(row, 'serie_id')]),
    )
    const titleOf = (id: string) => showOf.get(id) ?? id
    const allowed = yield* allowedTitles(ids.map(titleOf), limit.maxRating)
    return ids.filter((id) => !allowed.has(titleOf(id)))
  })

/** `items` without what the youngest child among `people` may not see. */
export const forChildren = <T extends { readonly id: string }>(
  people: ReadonlyArray<string>,
  items: ReadonlyArray<T>,
) =>
  Effect.gen(function* () {
    const limit = yield* groupLimit(people)
    if (!limit || !items.length) return items
    const allowed = yield* allowedTitles(
      items.map((item) => item.id),
      limit.maxRating,
    )
    return items.filter((item) => allowed.has(item.id))
  })

/** Whether the youngest child among `attendees` may play `film`: the
 * server's check before any source (#1957). */
export const childMayPlay = (attendees: ReadonlyArray<string>, film: string) =>
  Effect.map(
    forChildren(attendees, [{ id: film }]),
    (kept) => kept.length === 1,
  )
