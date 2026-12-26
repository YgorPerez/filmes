import { Effect, Schema } from 'effect'
import { searchKey } from '../catalog/search-key.ts'
import { noGenomeSql } from '../catalog/tag-films.ts'
import { keywordLabels } from '../catalog/title.ts'
import {
  GENOME_MIN_RELEVANCE,
  MOVIELENS_TAG_MIN_USERS,
} from '../evidence/ruler.ts'
import { forChildren } from '../households/child-limit.ts'
import {
  Environment,
  type EngineError,
  type Weights,
} from '../runtime/EngineError.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { cachedRead, type Run } from '../runtime/Run.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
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
  const { left_out, same } = yield* (yield* Environment).readConfig(
    'theme_rows',
    ThemeRowsToml,
  )
  const ofAList = yield* namesAList
  const out = new Set(left_out.map(labelKey))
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

/** The Tags próprias of each of `films`, the ones that most set it apart
 * first: the Tag Genome's, then MovieLens's, then the TMDB keywords of a
 * title with no genome, the rarest first. Never a Tag do modelo. */
const ownTags = (
  db: Connection,
  films: ReadonlyArray<string>,
  { mood }: Weights,
): Effect.Effect<
  ReadonlyMap<string, ReadonlyMap<string, string>>,
  SqliteError
> =>
  Effect.gen(function* () {
    const ids = JSON.stringify(films)
    const among = 'IN (SELECT value FROM json_each(?))'
    const rows = yield* db.all(
      `SELECT p.filme_id AS film, p.tag AS tag, 0 AS source, p.posicao AS place
         FROM posicoes_das_tags p
         JOIN genoma g ON g.filme_id = p.filme_id AND g.tag = p.tag
         WHERE p.fonte = 'genoma' AND p.filme_id ${among}
           AND p.posicao <= ? AND g.relevancia >= ?
       UNION ALL
       SELECT p.filme_id, p.tag, 1, p.posicao FROM posicoes_das_tags p
         JOIN tags_movielens t ON t.filme_id = p.filme_id AND t.tag = p.tag
         WHERE p.fonte = 'tags_movielens' AND p.filme_id ${among}
           AND p.posicao <= ? AND t.usuarios >= ?
       UNION ALL
       SELECT k.filme_id, k.palavra, 2, -r.raridade FROM palavras_chave_tmdb k
         JOIN palavras_tmdb_no_catalogo r ON r.palavra = k.palavra
         WHERE k.filme_id ${among} AND ${noGenomeSql('k.filme_id')}
       ORDER BY source, place, tag`,
      ids,
      mood.genome_own_tags,
      GENOME_MIN_RELEVANCE,
      ids,
      mood.movielens_own_tags,
      MOVIELENS_TAG_MIN_USERS,
      ids,
    )
    const own = new Map<string, Map<string, string>>()
    for (const row of rows) {
      const film = text(row, 'film')
      const tag = text(row, 'tag')
      const tags = own.get(film) ?? new Map<string, string>()
      if (!tags.has(searchKey(tag))) tags.set(searchKey(tag), tag)
      own.set(film, tags)
    }
    return own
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
    const { min_titles, titles, rows, same_titles } = weights.similar_themes
    const own = yield* (yield* Sqlite).read((db) =>
      ownTags(db, [film, ...similar.map(({ id }) => id)], weights),
    )
    const labelOf = yield* keywordLabels
    const meaningOf = yield* readMeanings
    const meant = new Set<string>()
    const themes: SimilarTheme[] = []
    for (const [key, tag] of own.get(film) ?? []) {
      if (themes.length === rows) break
      const label = labelOf(tag)
      const meaning = label && meaningOf({ tag, label })
      if (!label || !meaning || meant.has(meaning)) continue
      const films = similar
        .filter(({ id }) => own.get(id)?.has(key))
        .slice(0, titles)
      if (
        films.length < min_titles ||
        themes.some((theme) => inCommon(theme.films, films) >= same_titles)
      )
        continue
      meant.add(meaning)
      themes.push({ tag, label, films })
    }
    return themes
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
