// The words a Wikidata genre goes by on a screen (#1034, #1058). Its
// Catálogo label is the Portuguese one when Wikidata has it, else the
// English one ("crime drama film", "psychological thriller film"). A genre
// `config/genre_labels.toml` names, or one the Tag Genome has under the same
// name in `config/tag_labels.toml` (#560; "vigilante" is "justiceiro"), is
// said in those words. Any other genre keeps its Portuguese label, without
// a leading "filme de" (#1296), and one without a Portuguese label has no
// words at all: the line about it is left out, never in English. The entity keeps its label, so the tag vocabulary
// still joins the genre and the genome tag by name.

import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import { Environment, type EnvironmentShape } from '../runtime/Environment.ts'
import { searchKey } from './search-key.ts'
import { tagLabels } from './tag-labels.ts'

/** What English genre labels end with and the genome's tags do not. */
const SUFFIX = / (?:film|movie)$/u

/** What Portuguese genre labels start with and a genre list does not need
 * to repeat: "filme de terror" is "terror" (#1296). "filme sobre crimes"
 * keeps its words. */
const FILM_OF = /^filmes? d[eoa]s? (?=\S)/iu

/** `config/genre_labels.toml`: the pt-BR label of a Wikidata genre that has
 * none on Wikidata, keyed by its English label in lower case (ADR 0002). */
const GenreLabelsToml = Schema.Record(
  Schema.String,
  Schema.Struct({ label: Schema.String }),
)

/** A genre's label and whether it is Portuguese → its screen words, or
 * null when it has none in Portuguese. */
export type GenreLabel = (label: string, portuguese: boolean) => string | null

/** Every label as it is: a round with no labeller. */
export const labelAsIs: GenreLabel = (label) => label

/** SQL, 1 when the entity `alias` has a Portuguese label: Wikidata's `pt`
 * or `pt-br`. An entity whose label is its QID has none; one with no row in
 * `rotulos_wikidata` keeps the label it was loaded with. */
export const portugueseLabelSql = (alias: string): string =>
  `(${alias}.rotulo <> ${alias}.id AND NOT EXISTS (
     SELECT 1 FROM rotulos_wikidata gr WHERE gr.item = ${alias}.id
       AND NULLIF(gr.pt, '') IS NULL AND NULLIF(gr.pt_br, '') IS NULL))`

const keyed = (entries: Iterable<readonly [string, string]>) =>
  new Map([...entries].map(([key, label]) => [searchKey(key), label] as const))

/** The genre labeller. A file `pnpm tag-labels` would refuse, or a broken
 * `genre_labels.toml`, labels nothing: a line's words never stop a
 * Recomendação. */
export const genreLabels: Effect.Effect<GenreLabel, never, Environment> =
  Effect.gen(function* () {
    const env = yield* Environment
    // Every Recomendação asks, and `evaluate` asks hundreds of times: the
    // two files are read again only when one of them changes.
    const stamp = [
      stampOf(join(env.config, 'tag_labels.toml')),
      stampOf(join(env.config, 'genre_labels.toml')),
    ].join('|')
    const known = cached.get(env.config)
    if (known?.stamp === stamp) return known.label
    const label = yield* readGenreLabels(env)
    cached.set(env.config, { stamp, label })
    return label
  })

/** A file's modification time and size, or `-` when it is missing. */
const stampOf = (path: string): string => {
  try {
    const stat = statSync(path)
    return `${stat.mtimeMs}:${stat.size}`
  } catch {
    return '-'
  }
}

/** The labeller of each config folder, with the files' stamp it was read
 * at. */
const cached = new Map<string, { stamp: string; label: GenreLabel }>()

const readGenreLabels = (
  env: EnvironmentShape,
): Effect.Effect<GenreLabel, never, Environment> =>
  Effect.gen(function* () {
    const tags = keyed(
      (yield* tagLabels.pipe(
        Effect.orElseSucceed(() => ({ labels: new Map<string, string>() })),
      )).labels,
    )
    const genres = existsSync(join(env.config, 'genre_labels.toml'))
      ? keyed(
          Object.entries(
            yield* env
              .readConfig('genre_labels', GenreLabelsToml)
              .pipe(Effect.orElseSucceed(() => ({}))),
          ).map(([genre, { label }]) => [genre, label] as const),
        )
      : new Map<string, string>()
    return (label, portuguese) => {
      const key = searchKey(label)
      const bare = key.replace(SUFFIX, '')
      return (
        genres.get(key) ??
        tags.get(key) ??
        tags.get(bare) ??
        (portuguese ? label.replace(FILM_OF, '') : null)
      )
    }
  })
