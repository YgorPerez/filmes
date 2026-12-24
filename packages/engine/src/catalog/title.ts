import { Effect, Schema } from 'effect'
import { text, textOrNull } from '../sqlite/row.ts'
import type { Connection, SqliteError, Row } from '../sqlite/Sqlite.ts'
import { casefold } from '../compat/text.ts'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  Environment,
  engineError,
  type EngineError,
  type EnvironmentShape,
} from '../runtime/EngineError.ts'

// The IMDb genres in Portuguese and in Wikidata, by fixed table (`catalogo/generos.py`). The keys are the 28 genres
// `title.basics` uses.

const PORTUGUESE: Readonly<Record<string, string>> = {
  Action: 'Ação',
  Adult: 'Adulto',
  Adventure: 'Aventura',
  Animation: 'Animação',
  Biography: 'Biografia',
  Comedy: 'Comédia',
  Crime: 'Crime',
  Documentary: 'Documentário',
  Drama: 'Drama',
  Family: 'Família',
  Fantasy: 'Fantasia',
  'Film-Noir': 'Noir',
  'Game-Show': 'Game show',
  History: 'História',
  Horror: 'Terror',
  Music: 'Música',
  Musical: 'Musical',
  Mystery: 'Mistério',
  News: 'Jornalismo',
  'Reality-TV': 'Reality show',
  Romance: 'Romance',
  'Sci-Fi': 'Ficção científica',
  Short: 'Curta-metragem',
  Sport: 'Esporte',
  'Talk-Show': 'Talk show',
  Thriller: 'Suspense',
  War: 'Guerra',
  Western: 'Faroeste',
}

/** The Wikidata film genre of each IMDb genre, so a Veto to a genre also
 * holds through `title.basics`. Adult, Music, Short and the TV ones have no
 * clear Wikidata film genre and are left out. */
export const WIKIDATA_GENRE: ReadonlyMap<string, string> = new Map([
  ['Action', 'Q188473'],
  ['Adventure', 'Q319221'],
  ['Animation', 'Q202866'],
  ['Biography', 'Q645928'],
  ['Comedy', 'Q157443'],
  ['Crime', 'Q959790'],
  ['Documentary', 'Q93204'],
  ['Drama', 'Q130232'],
  ['Family', 'Q1361932'],
  ['Fantasy', 'Q157394'],
  ['Film-Noir', 'Q185867'],
  ['History', 'Q17013749'],
  ['Horror', 'Q200092'],
  ['Musical', 'Q842256'],
  ['Mystery', 'Q1200678'],
  ['Romance', 'Q1054574'],
  ['Sci-Fi', 'Q471839'],
  ['Sport', 'Q1339864'],
  ['Thriller', 'Q2484376'],
  ['War', 'Q369747'],
  ['Western', 'Q172980'],
])

/** The genre in Portuguese; one the table does not know stays as the IMDb
 * wrote it, so it does not vanish from the card. */
export const genreInPortuguese = (genre: string): string =>
  PORTUGUESE[genre] ?? genre

/** Each film's IMDb genres, in Portuguese, in the IMDb's order. */
export const imdbGenresOf = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<Map<string, string[]>, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT filme_id, genero FROM generos_imdb WHERE filme_id IN (${ids.map(() => '?').join(', ')}) ORDER BY filme_id, ordem`,
      ...ids,
    ),
    (rows) => {
      const genres = new Map<string, string[]>()
      for (const row of rows) {
        const id = text(row, 'filme_id')
        genres.set(id, [
          ...(genres.get(id) ?? []),
          genreInPortuguese(text(row, 'genero')),
        ])
      }
      return genres
    },
  )

// The text a name is matched by in the Catálogo search (`search.ts`), apart so the SQL function `search_key`
// (`sqlite/functions.ts`) can use it too.

/** NFKD without the marks, casefolded, each run of anything but letters and
 * digits one space, trimmed: "Almodóvar" and "almodovar" are the same,
 * "Occupe-toi d'Amélie" is "occupe toi d amelie". */
export const searchKey = (name: string): string =>
  casefold(name.normalize('NFKD').replace(/\p{M}/gu, ''))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Where `query` is in the key: whole, at the start, at a word, anywhere
 * (as `searchCatalog`'s rank); null when it is not. */
export const rankOf = (key: string, query: string): number | null =>
  key === query
    ? 0
    : key.startsWith(query)
      ? 1
      : ` ${key}`.includes(` ${query}`)
        ? 2
        : key.includes(query)
          ? 3
          : null

// The title a film shows (#470, map #451): the Brazilian one first, the original as the secondary line. Every
// output that names a film takes it from here, so the rule lives in one place.

/** A film's titles in the Catálogo: the chosen Brazilian one
 * (`titulo_br`) and IMDb's original. */
interface CatalogTitles {
  readonly brTitle: string | null
  readonly originalTitle: string
}

/** What a screen shows. */
interface FilmTitles {
  /** The Brazilian title, else TMDB's pt-BR one, else the original. */
  readonly title: string
  /** The original title when its search key differs from `title`'s. */
  readonly originalTitle: string | null
}

/** The display rule: `titulo_br`, else the pt-BR title TMDB gave where the
 * screen already asked it, else the original. */
export const filmTitles = (
  names: CatalogTitles,
  tmdbTitle: string | null = null,
): FilmTitles => {
  const title = names.brTitle ?? (tmdbTitle || names.originalTitle)
  return {
    title,
    originalTitle:
      searchKey(names.originalTitle) === searchKey(title)
        ? null
        : names.originalTitle,
  }
}

/** The display title of `filmes` under `alias`, in SQL, with no TMDB. */
export const displayTitleSql = (alias: string): string =>
  `COALESCE(${alias}.titulo_br, ${alias}.titulo_original, ${alias}.titulo)`

/** The columns `titlesOfRow` reads, of `filmes` under `alias`. */
export const titleColumnsSql = (alias: string): string =>
  `${alias}.titulo_br, COALESCE(${alias}.titulo_original, ${alias}.titulo) AS titulo_original`

/** The titles of a row that selected `titleColumnsSql`. */
export const titlesOfRow = (row: Row): FilmTitles =>
  filmTitles({
    brTitle: textOrNull(row, 'titulo_br'),
    originalTitle:
      textOrNull(row, 'titulo_original') ?? textOrNull(row, 'titulo') ?? '',
  })

/** The display title of each film of `ids` the Catálogo has: a label a
 * file stored (an import's primaryTitle, a Declarado written before #470)
 * shows the rule's title instead. */
export const displayTitlesOf = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<ReadonlyMap<string, string>, SqliteError> =>
  ids.length === 0
    ? Effect.succeed(new Map())
    : Effect.map(
        db.all(
          `SELECT f.id, ${displayTitleSql('f')} AS titulo FROM filmes f
            WHERE f.id IN (SELECT value FROM json_each(?))`,
          JSON.stringify([...new Set(ids)]),
        ),
        (rows) =>
          new Map(rows.map((row) => [text(row, 'id'), text(row, 'titulo')])),
      )

/** The Brazilian title (`titulo_br`) of each film of `ids` that has one. */
export const brTitlesOf = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<ReadonlyMap<string, string>, SqliteError> =>
  ids.length === 0
    ? Effect.succeed(new Map())
    : Effect.map(
        db.all(
          `SELECT f.id, f.titulo_br FROM filmes f
            WHERE f.titulo_br IS NOT NULL
              AND f.id IN (SELECT value FROM json_each(?))`,
          JSON.stringify([...new Set(ids)]),
        ),
        (rows) =>
          new Map(rows.map((row) => [text(row, 'id'), text(row, 'titulo_br')])),
      )

// `config/tag_labels.toml` (#560): the pt-BR label of each Tag Genome tag a screen may show, keyed by the tag as
// the genome has it (lower case, English; ADR 0002), or `hidden = true` for a tag that says nothing about the film
// (praise, a rating, a crude word). A tag without an entry is never shown: the interface has no English tags. `pnpm
// tag-labels` lists the tags the database needs and checks the file covers them.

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

// The words a Wikidata genre goes by on a screen (#1034, #1058). Its Catálogo label is the Portuguese one when
// Wikidata has it, else the English one ("crime drama film", "psychological thriller film"). A genre
// `config/genre_labels.toml` names, or one the Tag Genome has under the same name in `config/tag_labels.toml`
// (#560; "vigilante" is "justiceiro"), is said in those words. Any other genre keeps its Portuguese label, without
// a leading "filme de" (#1296), and one without a Portuguese label has no words at all: the line about it is left
// out, never in English. The entity keeps its label, so the tag vocabulary still joins the genre and the genome tag
// by name.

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
      genreLabelStampOf(join(env.config, 'tag_labels.toml')),
      genreLabelStampOf(join(env.config, 'genre_labels.toml')),
    ].join('|')
    const known = genreLabelCached.get(env.config)
    if (known?.stamp === stamp) return known.label
    const label = yield* readGenreLabels(env)
    genreLabelCached.set(env.config, { stamp, label })
    return label
  })

/** A file's modification time and size, or `-` when it is missing. */
const genreLabelStampOf = (path: string): string => {
  try {
    const stat = statSync(path)
    return `${stat.mtimeMs}:${stat.size}`
  } catch {
    return '-'
  }
}

/** The labeller of each config folder, with the files' stamp it was read
 * at. */
const genreLabelCached = new Map<string, { stamp: string; label: GenreLabel }>()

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
