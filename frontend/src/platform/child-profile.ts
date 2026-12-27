import {
  groupLimit,
  stricterRating,
  titlesOverLimit,
  type ClassIndRating,
  type Engine,
} from '@filmes/engine'
import type { GalleryAgeRating } from '@filmes/finder/filter-query'
import { badgeOf } from '#/content/gallery-search'
import { CHILD_LIMIT } from '#/content/profile-reasons'
import { logEngineError } from './engine-log'
import { ProfileRefused } from './profile-session'
import { requestMemo } from './server-env'

// A child's profile that someone else opened (#3677): no title over her limit leaves a server function. Only a
// Pessoa who is no Dono has a limit, and she has no sign-in, so the site has her only when borrowed. One filter over
// every answer, so a page added later is within it. The caller gives the engine, so this adds no importer to
// `engine.ts`.

/** The page fails, and the log says why. */
function unavailable(outcome: Parameters<typeof logEngineError>[0]) {
  logEngineError(outcome)
  return new Error('unavailable')
}

/** Whose profile is in use, or nobody. */
export type Who = { readonly person: string; readonly borrowed?: true } | null

/** What a child's profile that someone else opened may see, or null: a
 * grown-up's, or her own sign-in. */
export const childRating = async (engine: Engine, owner: Who) =>
  owner?.borrowed
    ? requestMemo('child-limit', async () => {
        const limit = await engine.run(groupLimit([owner.person]))
        // Not a guess of what she may see: the page fails.
        if (limit.exitCode !== 0) throw unavailable(limit)
        return limit.output && limit.output.maxRating
      })
    : null

/** `search` with "Classificação até" at most what `maxRating` allows. */
export function searchWithin<S extends { classificacao?: GalleryAgeRating }>(
  search: S,
  maxRating: ClassIndRating,
): S {
  const { classificacao } = search
  const current =
    classificacao === undefined ? undefined : badgeOf(classificacao)
  const rating = stricterRating(current, maxRating)
  const value = (rating === 'L' ? 'L' : Number(rating)) as GalleryAgeRating
  return { ...search, classificacao: value }
}

/** The filters of a page of the Catálogo, within her limit, so each page is
 * full and the count is right. */
export async function childFilters<
  S extends { classificacao?: GalleryAgeRating },
>(engine: Engine, owner: Who, search: S): Promise<S> {
  const maxRating = await childRating(engine, owner)
  return maxRating ? searchWithin(search, maxRating) : search
}

const isTitle = (value: unknown): value is string =>
  typeof value === 'string' && /^tt\d+$/.test(value)

const isRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** The title an object is, by the key each answer names it with (the
 * Retrospectiva says `filmId` and `film`). */
const titleOf = ({ id, filmId, film }: Record<string, unknown>) =>
  [id, filmId, film].find(isTitle)

/** The titles an item of a list is about: what a field of its own holds, a
 * title in it, or the key of a pair. */
function titlesNamed(item: unknown): string[] {
  if (isTitle(item)) return [item]
  if (Array.isArray(item))
    return isTitle(item[0]) && !item.every(isTitle) ? [item[0]] : []
  if (!isRecord(item)) return []
  return Object.values(item).flatMap((value) =>
    isTitle(value) ? value : (isRecord(value) && titleOf(value)) || [],
  )
}

/** Every title id in `value`, a key or a text. */
function titlesIn(value: unknown, found = new Set<string>()) {
  if (isTitle(value)) found.add(value)
  else if (Array.isArray(value)) for (const item of value) titlesIn(item, found)
  else if (isRecord(value))
    for (const [key, item] of Object.entries(value)) {
      if (isTitle(key)) found.add(key)
      titlesIn(item, found)
    }
  return found
}

/** `value` without the titles `hidden`: a list loses its items, a map its
 * keys, and a field that is one of them is null. */
function without(value: unknown, hidden: ReadonlySet<string>): unknown {
  if (Array.isArray(value))
    return value
      .filter((item) => !titlesNamed(item).some((id) => hidden.has(id)))
      .map((item) => without(item, hidden))
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !hidden.has(key))
      .map(([key, item]) => [
        key,
        isRecord(item) && hidden.has(titleOf(item) ?? '')
          ? null
          : without(item, hidden),
      ]),
  )
}

/** Runs `read` for `owner`: in a child's profile, refused when `asked` names
 * a title over her limit, and its answer comes without any. */
export async function withinChild<A>(
  engine: Engine,
  owner: Who,
  asked: unknown,
  read: () => Promise<A>,
): Promise<A> {
  if (!owner || !(await childRating(engine, owner))) return read()
  const over = async (ids: readonly string[]) => {
    const hidden = await engine.run(titlesOverLimit([owner.person], ids))
    if (hidden.exitCode !== 0) throw unavailable(hidden)
    return new Set<string>(hidden.output)
  }
  const named = isRecord(asked) ? Object.values(asked).filter(isTitle) : []
  if (isTitle(asked)) named.push(asked)
  if ((await over(named)).size > 0) throw new ProfileRefused(CHILD_LIMIT)
  const answer = await read()
  return without(answer, await over([...titlesIn(answer)])) as A
}
