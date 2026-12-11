// `config/tag_labels.toml` (#560): the pt-BR label of each Tag Genome tag a
// screen may show, keyed by the tag as the genome has it (lower case,
// English; ADR 0002), or `hidden = true` for a tag that says nothing about
// the film (praise, a rating, a crude word). A tag without an entry is never
// shown: the interface has no English tags. `pnpm tag-labels` lists the
// tags the database needs and checks the file covers them.

import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { searchKey } from './search-key.ts'

const TagLabelsToml = Schema.Record(
  Schema.String,
  Schema.Struct({
    label: Schema.optionalKey(Schema.String),
    hidden: Schema.optionalKey(Schema.Boolean),
  }),
)

export interface TagLabels {
  /** The pt-BR label by tag. */
  readonly labels: ReadonlyMap<string, string>
  /** The tags never shown. */
  readonly hidden: ReadonlySet<string>
}

/** Why an entry is wrong, or undefined. */
const problem = (
  tag: string,
  entry: { readonly label?: string; readonly hidden?: boolean },
): string | undefined => {
  if (tag !== tag.toLowerCase()) return 'a chave tem maiúscula'
  const hasLabel = entry.label !== undefined && entry.label.trim() !== ''
  if (hasLabel === (entry.hidden === true) || entry.hidden === false)
    return 'precisa de label ou de hidden = true, um só'
  return undefined
}

/** The file's labels and hidden tags; both empty without the file. A key
 * with an upper-case letter, or an entry without exactly one of `label`
 * and `hidden = true`, is `invalid_config`. Every Recomendação asks (the
 * keyword labels of #1404), `evaluate` hundreds of times, and the file
 * holds a label for every TMDB keyword of a Candidato: it is read again
 * only when it changes, as `genreLabels` does. */
export const tagLabels: Effect.Effect<TagLabels, EngineError, Environment> =
  Effect.gen(function* () {
    const env = yield* Environment
    const file = join(env.config, 'tag_labels.toml')
    const stamp = stampOf(file)
    const known = cached.get(file)
    if (known?.stamp === stamp) return known.labels
    const labels = yield* readTagLabels(file)
    cached.set(file, { stamp, labels })
    return labels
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

/** The labels of each file, with the stamp they were read at. A file that
 * fails is never kept, so it fails again until it is fixed. */
const cached = new Map<string, { stamp: string; labels: TagLabels }>()

const readTagLabels = (
  file: string,
): Effect.Effect<TagLabels, EngineError, Environment> =>
  Effect.gen(function* () {
    const env = yield* Environment
    const labels = new Map<string, string>()
    const hidden = new Set<string>()
    if (!existsSync(file)) return { labels, hidden }
    for (const [tag, entry] of Object.entries(
      yield* env.readConfig('tag_labels', TagLabelsToml),
    )) {
      const wrong = problem(tag, entry)
      if (wrong !== undefined)
        return yield* engineError(
          'invalid_config',
          `${file}: ${JSON.stringify(tag)}: ${wrong}`,
        )
      if (entry.label === undefined) hidden.add(tag)
      else labels.set(tag, entry.label)
    }
    return { labels, hidden }
  })

/** A TMDB keyword's label (#1404), by the search key of its name, as the
 * tag vocabulary joins them: "feel good" reads "feel-good"'s. Undefined for
 * a hidden key or one with no label: such a keyword never shows. */
export const keywordLabeller = (
  labels: TagLabels,
): ((keyword: string) => string | undefined) => {
  const known = labellers.get(labels)
  if (known !== undefined) return known
  const labeller = makeKeywordLabeller(labels)
  labellers.set(labels, labeller)
  return labeller
}

/** The labeller of each labels object `tagLabels` keeps. */
const labellers = new WeakMap<
  TagLabels,
  (keyword: string) => string | undefined
>()

const makeKeywordLabeller = (
  labels: TagLabels,
): ((keyword: string) => string | undefined) => {
  const hidden = new Set([...labels.hidden].map(searchKey))
  const byKey = new Map<string, string>()
  for (const [tag, label] of labels.labels)
    if (!byKey.has(searchKey(tag))) byKey.set(searchKey(tag), label)
  return (keyword) => {
    const key = searchKey(keyword)
    return hidden.has(key) ? undefined : byKey.get(key)
  }
}

/** `keywordLabeller` over the file, for a line's words: a file `pnpm
 * tag-labels` would refuse labels nothing, and a line's words never stop a
 * Recomendação (as `genreLabels`). */
export const keywordLabels: Effect.Effect<
  (keyword: string) => string | undefined,
  never,
  Environment
> = tagLabels.pipe(
  Effect.map(keywordLabeller),
  Effect.orElseSucceed(() => () => undefined),
)

/** What `pnpm tag-labels` needs: the file, checked, and the database. */
export const tagLabelsPlan: Effect.Effect<
  { readonly labels: TagLabels; readonly database: string | undefined },
  EngineError,
  Environment
> = Effect.gen(function* () {
  const { paths } = yield* Environment
  return { labels: yield* tagLabels, database: paths.database }
})
