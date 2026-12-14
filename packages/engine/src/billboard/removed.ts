// What the tag Restrições took out, on the Cartaz (#538): the films of the
// current version's `removed` (#537), by Restrição, each with the tag that
// took it, for "Trazer de volta". A film a Veto by tag group took is left
// out: the Exceções never lift a Veto. Only an open Session shows it. The
// tag is shown by its pt-BR label from `config/tag_labels.toml` (#560); a
// hidden or unlabelled tag is not shown at all (#934).

import { Effect } from 'effect'
import {
  isMapping,
  isSequence,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { tagLabels } from '../catalog/tag-labels.ts'
import { displayTitleSql } from '../catalog/title.ts'
import type { StoredConstraint } from '../recommendation/constraints.ts'
import { constraintLabel } from '../recommendation/constraints/index.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

/** A film a tag Restrição took out. */
export interface BillboardRemovedFilm {
  readonly id: string
  readonly title: string
  /** The pt-BR label of the tag that took it ("deprimente"), or null
   * when `tag_labels.toml` hides the tag or has no label for it. */
  readonly tag: string | null
}

/** The films one tag Restrição took out of the top. */
export interface BillboardRemoved {
  /** The Restrição's name (`no_sad`). */
  readonly constraint: string
  /** "3 tirados por nada triste". */
  readonly text: string
  readonly films: ReadonlyArray<BillboardRemovedFilm>
}

interface Removal {
  readonly filmId: string
  readonly constraint: string
  readonly tag: string
}

const jsonList = (value: YamlValue | undefined): unknown[] => {
  const json = value === undefined ? null : yamlToJson(value)
  return Array.isArray(json) ? json : []
}

const removalsOf = (front: YamlMapping): Removal[] =>
  jsonList(front.get('removed'))
    .map((item) => item as Removal)
    .filter((item) => item.constraint !== 'veto')

const storedOf = (front: YamlMapping): StoredConstraint[] => {
  const context = front.get('context')
  return isMapping(context) && isSequence(context.get('constraints'))
    ? (jsonList(context.get('constraints')) as StoredConstraint[])
    : []
}

const textOf = (count: number, label: string): string =>
  `${count} ${count === 1 ? 'tirado' : 'tirados'} por ${label}`

/** The strip of an open Session's current version, by Restrição in the
 * order they first come; empty when nothing was taken out. */
export const removedStrip = (
  db: Connection,
  front: YamlMapping,
): Effect.Effect<
  ReadonlyArray<BillboardRemoved>,
  SqliteError | EngineError,
  Environment
> =>
  Effect.gen(function* () {
    const stored = storedOf(front)
    const removals = removalsOf(front)
    if (!removals.length) return []
    const { labels } = yield* tagLabels
    const titles = new Map(
      (yield* db.all(
        `SELECT f.id, ${displayTitleSql('f')} AS titulo FROM filmes f
       WHERE f.id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(removals.map((item) => item.filmId)),
      )).map((row) => [String(row['id']), String(row['titulo'])]),
    )
    const groups = new Map<string, BillboardRemovedFilm[]>()
    for (const { filmId, constraint, tag } of removals) {
      const films = groups.get(constraint) ?? []
      films.push({
        id: filmId,
        title: titles.get(filmId) ?? filmId,
        tag: labels.get(tag.toLowerCase()) ?? null,
      })
      groups.set(constraint, films)
    }
    return [...groups].map(([constraint, films]) => {
      const own = stored.find((s) => s.name === constraint)
      const label =
        (own && constraintLabel(own)) ?? constraint.replaceAll('_', ' ')
      return { constraint, text: textOf(films.length, label), films }
    })
  })
