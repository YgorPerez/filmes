import { Effect, Schema } from 'effect'
import { searchKey } from '../catalog/search-key.ts'
import { ownTags } from '../catalog/tag-films.ts'
import { readTagGroups } from '../catalog/tag-groups.ts'
import { keywordLabels } from '../catalog/title.ts'
import { forChildren } from '../households/child-limit.ts'
import {
  Environment,
  type EngineError,
  type Weights,
} from '../runtime/EngineError.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { cachedRead, type Run } from '../runtime/Run.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { namesAList } from './preferences.ts'
import {
  keptSimilar,
  type SimilarTitle,
  type SimilarTitlesRequest,
} from './similar-titles.ts'

// The Parecidos of a title in rows by theme (#3842, spec #3808): each row is one of its Tags próprias with a pt-BR
// label, over the titles the Parecido already found that have the tag as their own too, in the Parecido's order.
// `config/theme_rows.toml` says which labels are no theme and which say the same; `[similar_themes]` of
// `config/weights.toml`, how many titles and rows.

export interface SimilarTheme {
  /** The tag as its source names it: Explorar filters by it. */
  readonly tag: string
  /** In Portuguese. */
  readonly label: string
  readonly films: ReadonlyArray<SimilarTitle>
}

const ThemeRowsToml = Schema.Struct({
  left_out_groups: Schema.Array(Schema.String),
  kept: Schema.Array(Schema.String),
  left_out: Schema.Array(Schema.String),
  same: Schema.Array(Schema.Array(Schema.String)),
})

/** A label's search key without the "s" that ends a word, so that
 * "fantasma" and "fantasmas" are one theme. */
const labelKey = (label: string): string =>
  searchKey(label).replaceAll(/(?<=\p{L}{3})s\b/gu, '')

/** What each label is about: one key for the labels that say the same,
 * undefined for one that is no theme. */
const readMeanings = Effect.gen(function* () {
  const { left_out_groups, kept, left_out, same } =
    yield* (yield* Environment).readConfig('theme_rows', ThemeRowsToml)
  const ofAList = yield* namesAList
  const grouped = (yield* readTagGroups)
    .filter(({ id }) => left_out_groups.includes(id))
    .flatMap(({ tags }) => tags)
  const stays = new Set(kept.map(labelKey))
  const out = new Set([
    ...grouped.map(labelKey).filter((key) => !stays.has(key)),
    ...left_out.map(labelKey),
  ])
  const groups = new Map(
    same.flatMap((labels) =>
      labels.map((label) => [labelKey(label), labelKey(labels[0]!)] as const),
    ),
  )
  return ({ tag, label }: { tag: string; label: string }) => {
    const key = labelKey(label)
    if (out.has(key) || [tag, label].some((name) => ofAList(searchKey(name))))
      return undefined
    return groups.get(key) ?? key
  }
})

/** How much of the titles in either row both have. */
function inCommon(
  a: ReadonlyArray<SimilarTitle>,
  b: ReadonlyArray<SimilarTitle>,
): number {
  const ids = new Set(a.map(({ id }) => id))
  const both = b.filter(({ id }) => ids.has(id)).length
  return both / (a.length + b.length - both)
}

/** The rows shown: with titles enough, and none that says what a row over it
 * says or has nearly its titles. */
function chosenRows(
  themes: ReadonlyArray<SimilarTheme & { readonly meaning: string }>,
  { min_titles, titles, rows, same_titles }: Weights['similar_themes'],
): ReadonlyArray<SimilarTheme> {
  const chosen: Array<(typeof themes)[number]> = []
  for (const theme of themes) {
    if (chosen.length === rows) break
    const films = theme.films.slice(0, titles)
    const said = chosen.some(
      (row) =>
        row.meaning === theme.meaning ||
        inCommon(row.films, films) >= same_titles,
    )
    if (films.length >= min_titles && !said) chosen.push({ ...theme, films })
  }
  return chosen.map(({ tag, label, films }) => ({ tag, label, films }))
}

const computeSimilarThemes = (
  request: SimilarTitlesRequest,
): Effect.Effect<
  ReadonlyArray<SimilarTheme>,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { film, viewer } = request
    const found = yield* keptSimilar(request)
    const similar =
      viewer === undefined ? found : yield* forChildren([viewer], found)
    const { weights } = yield* Environment
    const own = yield* (yield* Sqlite).read((db) =>
      ownTags(
        db,
        [film, ...similar.map(({ id }) => id)],
        weights,
        weights.similar_themes.min_relevance,
      ),
    )
    const labelOf = yield* keywordLabels
    const meaningOf = yield* readMeanings
    const themes = [...(own.get(film) ?? [])].flatMap(([key, tag]) => {
      const label = labelOf(tag)
      const meaning = label && meaningOf({ tag, label })
      if (!label || !meaning) return []
      const films = similar.filter(({ id }) => own.get(id)?.has(key))
      return [{ tag, label, meaning, films }]
    })
    return chosenRows(themes, weights.similar_themes)
  })

/** The titles most like `film` in rows by theme, the theme that most sets it
 * apart first; none when no theme has titles enough. Fails `unknown_target`
 * on an id out of the Catálogo. */
export const similarThemes = (request: SimilarTitlesRequest) =>
  cachedRead(
    'similarThemes',
    request,
    { perViewer: true, scope: { viewer: true } },
    computeSimilarThemes(request),
  )
