import { Effect, Schema } from 'effect'
import { searchKey } from '../catalog/search-key.ts'
import { ownTags, saidTags } from '../catalog/tag-films.ts'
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
import {
  combinedThemes,
  inCommon,
  type Said,
  type Theme,
} from './combined-themes.ts'
import { namesAList } from './preferences.ts'
import {
  keptSimilar,
  type SimilarTitle,
  type SimilarTitlesRequest,
} from './similar-titles.ts'

// The Parecidos of a title in rows by theme (#3842, spec #3808): each row is one of its Tags próprias with a pt-BR
// label, over the titles the Parecido already found that have the tag as their own too, in the Parecido's order. After them
// come the rows of two or three themes together (#3843, `combined-themes.ts`).
// `config/theme_rows.toml` says which labels are no theme, which are none to browse by and which say the same; `[similar_themes]` of
// `config/weights.toml`, how many titles and rows.

export interface SimilarTheme {
  /** The tag as its source names it, or the two or three whose titles have
   * them all: Explorar filters by them. */
  readonly tags: ReadonlyArray<string>
  /** In Portuguese: "Natal", "Natal, romance, aconchegante". */
  readonly label: string
  readonly films: ReadonlyArray<SimilarTitle>
}

const ThemeRowsToml = Schema.Struct({
  left_out_groups: Schema.Array(Schema.String),
  kept: Schema.Array(Schema.String),
  left_out: Schema.Array(Schema.String),
  not_to_browse_by: Schema.Array(Schema.String),
  same: Schema.Array(Schema.Array(Schema.String)),
  within: Schema.Array(Schema.Array(Schema.String)),
})

/** A label's search key without the "s" that ends a word, so that
 * "fantasma" and "fantasmas" are one theme. */
const labelKey = (label: string): string =>
  searchKey(label).replaceAll(/(?<=\p{L}{3})s\b/gu, '')

/** What each label is about: one key for the labels that say the same,
 * undefined for one that is no theme; and whether one says the other. */
const readMeanings = Effect.gen(function* () {
  const { left_out_groups, kept, left_out, not_to_browse_by, same, within } =
    yield* (yield* Environment).readConfig('theme_rows', ThemeRowsToml)
  const ofAList = yield* namesAList
  const grouped = (yield* readTagGroups)
    .filter(({ id }) => left_out_groups.includes(id))
    .flatMap(({ tags }) => tags)
  const stays = new Set(kept.map(labelKey))
  const out = new Set([
    ...grouped.map(labelKey).filter((key) => !stays.has(key)),
    ...[...left_out, ...not_to_browse_by].map(labelKey),
  ])
  const groups = new Map(
    same.flatMap((labels) =>
      labels.map((label) => [labelKey(label), labelKey(labels[0]!)] as const),
    ),
  )
  const keyOf = (label: string) => {
    const key = labelKey(label)
    return groups.get(key) ?? key
  }
  const wider = new Map(
    within.map(([label, ...others]) => [
      keyOf(label!),
      new Set(others.map(keyOf)),
    ]),
  )
  return {
    meaningOf: ({ tag, label }: { tag: string; label: string }) =>
      out.has(labelKey(label)) ||
      [tag, label].some((name) => ofAList(searchKey(name)))
        ? undefined
        : keyOf(label),
    says: (meaning: string, other: string) =>
      wider.get(meaning)?.has(other) === true,
  }
})

/** The rows shown: with titles enough, and none that says what a row over it
 * says or has nearly its titles. */
function chosenRows(
  themes: ReadonlyArray<Theme>,
  { min_titles, titles, rows, same_titles }: Weights['similar_themes'],
): ReadonlyArray<Theme> {
  const chosen: Theme[] = []
  for (const theme of themes) {
    if (chosen.length === rows) break
    const films = theme.films.slice(0, titles)
    const said = chosen.some(
      (row) =>
        row.meaning === theme.meaning ||
        inCommon(row, { films }) >= same_titles,
    )
    if (films.length >= min_titles && !said) chosen.push({ ...theme, films })
  }
  return chosen
}

const oncePerTag = <T>(read: (tag: string) => T) => {
  const known = new Map<string, T>()
  return (tag: string): T => {
    if (!known.has(tag)) known.set(tag, read(tag))
    return known.get(tag)!
  }
}

/** How many people gave the title each theme, by its most used tag: whoever
 * wrote "animation" said "animated" too. */
function byMeaning(
  tags: ReadonlyMap<string, number>,
  themeOf: (tag: string) => { readonly meaning: string } | undefined,
): ReadonlyMap<string, number> {
  const said = new Map<string, number>()
  for (const [tag, users] of tags) {
    const meaning = themeOf(tag)?.meaning
    if (meaning !== undefined)
      said.set(meaning, Math.max(said.get(meaning) ?? 0, users))
  }
  return said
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
    const ids = [film, ...similar.map(({ id }) => id)]
    const { own, tagged } = yield* (yield* Sqlite).read((db) =>
      Effect.all({
        own: ownTags(db, ids, weights, weights.similar_themes.min_relevance),
        tagged: saidTags(db, ids, weights.similar_themes.combined_min_users),
      }),
    )
    const labelOf = yield* keywordLabels
    const { meaningOf, says } = yield* readMeanings
    // The titles share most of their tags: each is read once.
    const themeOf = oncePerTag((tag) => {
      const label = labelOf(tag)
      const meaning = label && meaningOf({ tag, label })
      return label && meaning ? { tag, label, meaning } : undefined
    })
    const themes = [...(own.get(film) ?? [])].flatMap(([key, tag]) => {
      const theme = themeOf(tag)
      // An address has its tags in a list with commas: "algiers, algeria"
      // would open the titles of two others.
      if (theme === undefined || tag.includes(',')) return []
      const films = similar.filter(({ id }) => own.get(id)?.has(key))
      return [{ ...theme, films }]
    })
    const said: Said = new Map(
      [...tagged].map(([id, tags]) => [id, byMeaning(tags, themeOf)]),
    )
    const rows = chosenRows(themes, weights.similar_themes)
    return [
      ...rows.map((theme) => ({ themes: [theme], films: theme.films })),
      ...combinedThemes(
        { film, themes, rows, said, says },
        weights.similar_themes,
      ),
    ].map((row) => ({
      tags: row.themes.map(({ tag }) => tag),
      label: row.themes.map(({ label }) => label).join(', '),
      films: row.films,
    }))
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
