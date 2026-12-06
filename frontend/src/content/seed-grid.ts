// The Grade de sementes of Nova Sessão (#499, map #455): server functions
// over the engine's `seedGrid` and `expandSeed`, which the grid calls as
// the Dono changes the Presentes and picks tiles.

import { createServerFn } from '@tanstack/react-start'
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

/** `seedGrid`'s input: the Presentes' slugs, the picked tiles and the
 * kind. */
export function seedGridParams(value: unknown) {
  const data = record(value)
  return {
    attendees: listOf(data.attendees, SLUG, 20),
    picked: listOf(data.picked ?? [], IMDB_ID, 5),
    ...kindOf(data.kind),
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

export type SeedLoaders = {
  grid: (request: ReturnType<typeof seedGridParams>) => Promise<SeedAnswer>
  expand: (
    request: ReturnType<typeof seedExpansionParams>,
  ) => Promise<SeedExpansionAnswer>
}

/** The grid's calls to the server. */
export const seedLoaders: SeedLoaders = {
  grid: (data) => readSeedGrid({ data }),
  expand: (data) => readSeedExpansion({ data }),
}
