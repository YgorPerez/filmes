import { Effect, Schema } from 'effect'
import { tagMembership } from '../recommendation/constraints/filters.ts'
import { offeredTags, type Tag } from '../recommendation/preferences.ts'
import { Environment } from '../runtime/EngineError.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'
import { among, passing, tagFilms } from './tag-films.ts'

// The tags of Filtros in the groups of `config/tag_groups.toml` (#3371), which places a tag by its pt-BR label; one it
// does not name goes to the last group. Each tag comes once by label, under the name that backs the most titles, and
// only with a title that passes the other filters.

/** A tag as Filtros offers it. */
export interface GroupedTag {
  readonly name: string
  readonly label: string
  /** How many titles that pass the other filters it backs. */
  readonly films: number
}

export interface BrowseTagGroup {
  readonly id: string
  /** In Portuguese. */
  readonly title: string
  /** How many tags it has. */
  readonly total: number
  /** The first of them, the most used first. */
  readonly tags: ReadonlyArray<GroupedTag>
}

/** The id of the last group. */
const OTHER = 'other'

const TagGroupsToml = Schema.Struct({
  other: Schema.String,
  groups: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      tags: Schema.Array(Schema.String),
    }),
  ),
})

export const readTagGroups = Effect.gen(function* () {
  const { groups, other } = yield* (yield* Environment).readConfig(
    'tag_groups',
    TagGroupsToml,
  )
  return [...groups, { id: OTHER, title: other, tags: [] }]
})

/** The titles each tag backs, by any source but its genres. */
const filmsOfTags = (db: Connection) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const { genome, movielens, others } = yield* tagFilms(db, weights)
    return (name: string): Uint32Array => {
      const key = searchKey(name)
      const own = [genome, movielens, others].flatMap((s) => s.get(key) ?? [])
      return own.length === 1
        ? own[0]!
        : Uint32Array.from(new Set(own.flatMap((list) => [...list])))
    }
  })

/** Whether each tag backs one of the titles, by a source or a genre. */
export const backsAny = (
  db: Connection,
  tags: ReadonlyArray<Tag>,
  passes: Uint8Array,
) =>
  Effect.gen(function* () {
    const filmsOf = yield* filmsOfTags(db)
    const { weights } = yield* Environment
    const kept: Tag[] = []
    for (const tag of tags) {
      if (among(filmsOf(tag.name), passes) > 0) {
        kept.push(tag)
        continue
      }
      const { genres, imdbGenres } = tag
      if (genres.length + imdbGenres.length === 0) continue
      const union = tagMembership(
        [{ ...tag, genome: [], movielens: [], tmdb: [] }],
        weights,
      ).filter(([, params]) => params.length > 0)
      const inGenre = yield* passing(
        db,
        [`f.id IN (${union.map(([sql]) => sql).join(' UNION ')})`],
        union.flatMap(([, params]) => [...params]),
      )
      if (inGenre.some((on, film) => on === 1 && passes[film] === 1))
        kept.push(tag)
    }
    return kept
  })

/** Every group with its tags, the most used first; on a tie, by label. A
 * group with none is left out. `taken` are the labels other filters offer. */
export const groupedTags = (
  db: Connection,
  passes: Uint8Array,
  taken: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const filmsOf = yield* filmsOfTags(db)
    const elsewhere = new Set(taken.map(searchKey))
    const byLabel = new Map<string, GroupedTag>()
    for (const { name, label } of yield* offeredTags(db)) {
      const at = searchKey(label)
      if (elsewhere.has(at)) continue
      const films = among(filmsOf(name), passes)
      if (films > (byLabel.get(at)?.films ?? 0))
        byLabel.set(at, { name, label, films })
    }
    const config = yield* readTagGroups
    const groupOf = new Map(
      config.flatMap(({ id, tags }) =>
        tags.map((label) => [searchKey(label), id] as const),
      ),
    )
    const groups = Map.groupBy(
      byLabel,
      ([label]) => groupOf.get(label) ?? OTHER,
    )
    return config.flatMap(({ id, title }): BrowseTagGroup[] => {
      const tags = (groups.get(id) ?? [])
        .map(([, tag]) => tag)
        .sort(
          (a, b) => b.films - a.films || a.label.localeCompare(b.label, 'pt'),
        )
      return tags.length === 0 ? [] : [{ id, title, total: tags.length, tags }]
    })
  })
