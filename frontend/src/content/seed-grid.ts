// The Grade de sementes of Nova Sessão (#499, map #455): server functions
// over the engine's `seedGrid` and `expandSeed`, which the grid calls as
// the Dono changes the Presentes and picks tiles, and the tiles' covers,
// asked apart a few at a time (#1507).

import { createServerFn } from '@tanstack/react-start'
import type { SeedGridFilters } from '@filmes/engine'
import type { SeedAnswer, SeedExpansionAnswer } from '#/platform/seed-grid'
import { ownerMiddleware, requireOwner } from './owner'

const IMDB_ID = /^tt\d+$/
const SLUG = /^[\p{L}\p{N}_-]+$/u

/** A list of strings that match `pattern`, at most `max`; else a throw. */
function listOf(value: unknown, pattern: RegExp, max: number): string[] {
  if (
    !Array.isArray(value) ||
    value.length > max ||
    !value.every((item) => typeof item === 'string' && pattern.test(item))
  )
    throw new Error('bad list')
  return value as string[]
}

/** The grid's kind (#531): `show` for Séries de TV; films when absent. */
function kindOf(value: unknown): { kind?: 'show' } {
  if (value === undefined || value === 'film') return {}
  if (value === 'show') return { kind: 'show' }
  throw new Error('bad kind')
}

const record = (value: unknown): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) throw new Error('no data')
  return value as Record<string, unknown>
}

const GENRE = /^[A-Za-z][A-Za-z -]{0,39}$/

/** The grid's filters (#1582): seen or unseen by the Presentes, IMDb
 * genres and decades; each left out when absent. */
function filtersOf(value: unknown): { filters?: SeedGridFilters } {
  if (value === undefined) return {}
  const data = record(value)
  const seen =
    data.seen === 'seen' || data.seen === 'unseen' ? data.seen : undefined
  if (data.seen !== undefined && seen === undefined) throw new Error('bad seen')
  const genres = listOf(data.genres ?? [], GENRE, 30)
  const decades: unknown = data.decades ?? []
  if (
    !Array.isArray(decades) ||
    decades.length > 20 ||
    !decades.every(
      (d: unknown) =>
        typeof d === 'number' &&
        Number.isInteger(d) &&
        d >= 1870 &&
        d <= 2090 &&
        d % 10 === 0,
    )
  )
    throw new Error('bad decades')
  const filters: SeedGridFilters = {
    ...(seen !== undefined && { seen }),
    ...(genres.length > 0 && { genres }),
    ...(decades.length > 0 && { decades: decades as number[] }),
  }
  return Object.keys(filters).length === 0 ? {} : { filters }
}

/** `seedGrid`'s input: the Presentes' slugs, the picked tiles, the kind
 * and the filters. */
export function seedGridParams(value: unknown) {
  const data = record(value)
  return {
    attendees: listOf(data.attendees, SLUG, 20),
    picked: listOf(data.picked ?? [], IMDB_ID, 5),
    ...kindOf(data.kind),
    ...filtersOf(data.filters),
  }
}

/** `expandSeed`'s input: the Presentes, the picked tile, the grid and its
 * kind. */
export function seedExpansionParams(value: unknown) {
  const data = record(value)
  const [filmId] = listOf([data.filmId], IMDB_ID, 1)
  return {
    attendees: listOf(data.attendees, SLUG, 20),
    filmId: filmId as string,
    shown: listOf(data.shown, IMDB_ID, 200),
    ...kindOf(data.kind),
  }
}

/** The covers' input: the films' IMDb ids, at most a grid's 24. */
export function seedCoversParams(value: unknown) {
  return { films: listOf(record(value).films, IMDB_ID, 24) }
}

const readSeedGrid = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(seedGridParams)
  .handler(async ({ context, data }): Promise<SeedAnswer> => {
    requireOwner(context.owner)
    const { appSeedTiles } = await import('#/platform/people')
    return appSeedTiles(data)
  })

const readSeedExpansion = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(seedExpansionParams)
  .handler(async ({ context, data }): Promise<SeedExpansionAnswer> => {
    requireOwner(context.owner)
    const { appSeedExpansion } = await import('#/platform/people')
    return appSeedExpansion(data)
  })

const readSeedCovers = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(seedCoversParams)
  .handler(
    async ({ context, data }): Promise<Record<string, string | null>> => {
      requireOwner(context.owner)
      const { appSeedCovers } = await import('#/platform/people')
      return appSeedCovers(data.films)
    },
  )

export type SeedLoaders = {
  grid: (request: ReturnType<typeof seedGridParams>) => Promise<SeedAnswer>
  /** The films' covers, null for a film with none. */
  covers: (
    request: ReturnType<typeof seedCoversParams>,
  ) => Promise<Record<string, string | null>>
  expand: (
    request: ReturnType<typeof seedExpansionParams>,
  ) => Promise<SeedExpansionAnswer>
}

/** The grid's calls to the server. */
export const seedLoaders: SeedLoaders = {
  grid: (data) => readSeedGrid({ data }),
  covers: (data) => readSeedCovers({ data }),
  expand: (data) => readSeedExpansion({ data }),
}
