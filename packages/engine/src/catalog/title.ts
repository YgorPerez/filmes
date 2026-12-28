import { Effect, Schema } from 'effect'
import { text, textOrNull } from '../sqlite/row.ts'
import {
  type Connection,
  type SqliteError,
  type Row,
  Sqlite,
} from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'
import { isAnimeSql } from './title-kind.ts'
import {
  DEFAULT_TITLE_NAMES,
  type KnownNames,
  mainNameSql,
  originalBeside,
  namePairOf,
  readsBrazilian,
  secondBeside,
  secondNameSql,
  type TitleNames,
} from './title-names.ts'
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

export { searchKey }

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

// The names a film shows (#470, #4187): the main one and the second one its reader chose, by the rule of
// `title-names.ts`. Every output that names a film takes them from here, so the rule lives in one place.

/** What a screen shows. */
export interface FilmTitles extends SecondTitle {
  /** The main name. */
  readonly title: string
  /** The original title when its search key differs from `title`'s. */
  readonly originalTitle: string | null
}

/** The second name of a title, beside any `title` an answer gives. */
export interface SecondTitle {
  /** The second name the reader chose; absent when she wants none or it is the
   * main one. */
  readonly secondTitle?: string
}

/** The names of a title for who chose `names`: TMDB's pt-BR title, where the
 * screen already asked it, stands for a Brazilian one it lacks. */
export const filmTitles = (
  known: KnownNames,
  names: TitleNames,
  tmdbTitle: string | null = null,
): FilmTitles => {
  const { main, second } = namePairOf(known, names, tmdbTitle)
  return {
    title: main,
    originalTitle: originalBeside(main, known.originalTitle),
    ...secondBeside(main, second),
  }
}

/** A title's names alone. */
export type Named = Pick<FilmTitles, 'title' | 'secondTitle'>

/** `title` and `secondTitle` alone, of what has more. */
export const shownNames = <T extends string | null>({
  title,
  secondTitle,
}: {
  readonly title: T
  readonly secondTitle?: string | undefined
}): { readonly title: T; readonly secondTitle?: string } => ({
  title,
  ...(secondTitle !== undefined && { secondTitle }),
})

/** The two names of a title for who chose `names`, with no TMDB. */
export const namesFor = (known: KnownNames, names: TitleNames): Named => {
  const { main, second } = namePairOf(known, names)
  return { title: main, ...secondBeside(main, second) }
}

/** The main name of `filmes` under `alias`, in SQL, with no TMDB: to match, to
 * sort or to say it alone. An answer that names a title takes `titlesSql`. */
export const displayTitleSql = mainNameSql

/** The columns `titulo` (or `main`) and `segundo_titulo` of `filmes` under `alias`, for
 * `secondOf`. */
export const titlesSql = (alias: string, main = 'titulo'): string =>
  `${mainNameSql(alias)} AS ${main}, ${secondNameSql(alias)} AS segundo_titulo`

/** The second name of a row that selected `titlesSql`. `main` is its column
 * with the main name. */
export const secondOf = (
  row: Readonly<Record<string, unknown>>,
  main = 'titulo',
): SecondTitle => {
  const [title, second] = [row[main], row['segundo_titulo']]
  return typeof title === 'string' && typeof second === 'string'
    ? secondBeside(title, second)
    : {}
}

/** The columns `namesOfRow` reads, of `filmes` under `alias`. */
export const titleColumnsSql = (alias: string): string =>
  `${alias}.titulo_br, COALESCE(${alias}.titulo_original, ${alias}.titulo) AS titulo_original,
   ${alias}.titulo_en, ${alias}.titulo_romaji,
   CASE WHEN ${alias}.titulo_romaji IS NULL THEN 0 ELSE ${isAnimeSql(alias)} END AS romaji_primeiro`

/** The names of a row that selected `titleColumnsSql`. */
export const namesOfRow = (row: Row): KnownNames => ({
  brTitle: textOrNull(row, 'titulo_br'),
  originalTitle:
    textOrNull(row, 'titulo_original') ?? textOrNull(row, 'titulo') ?? '',
  englishTitle: textOrNull(row, 'titulo_en'),
  romajiTitle: textOrNull(row, 'titulo_romaji'),
  anime: row['romaji_primeiro'] === 1,
})

/** The titles of a row that selected `titleColumnsSql`, for who chose
 * `names`. */
export const titlesOfRow = (row: Row, names: TitleNames): FilmTitles =>
  filmTitles(namesOfRow(row), names)

/** The names of each film of `ids` the Catálogo has: a label a file stored (an
 * import's primaryTitle, a Declarado written before #470) shows the rule's
 * instead. */
export const namesOf = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<ReadonlyMap<string, Named>, SqliteError> =>
  ids.length === 0
    ? Effect.succeed(new Map())
    : Effect.map(
        db.all(
          `SELECT f.id, ${titlesSql('f')} FROM filmes f
            WHERE f.id IN (SELECT value FROM json_each(?))`,
          JSON.stringify([...new Set(ids)]),
        ),
        (rows) =>
          new Map(
            rows.map((row) => [
              text(row, 'id'),
              { title: text(row, 'titulo'), ...secondOf(row) },
            ]),
          ),
      )

/** Of `ids`, the titles whose logo would say another name than the main one the
 * reader chose: TMDB's logos are in Portuguese, or in English without one
 * (#3959), and the typed title says her name (#4183). */
export const misnamedByLogo = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<ReadonlySet<string>, SqliteError> =>
  Effect.gen(function* () {
    const names = yield* db.titleNames
    if (names.main === DEFAULT_TITLE_NAMES.main || ids.length === 0)
      return new Set()
    const rows = yield* db.all(
      `SELECT f.id, ${titleColumnsSql('f')} FROM filmes f
        WHERE f.id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(ids),
    )
    return new Set(
      rows.flatMap((row) =>
        readsBrazilian(namesOfRow(row), names) ? [] : [text(row, 'id')],
      ),
    )
  })

/** An answer's film with a title someone wrote down before: in a Sessão's file,
 * in an import. */
interface WrittenTitle {
  readonly title: string | null
  readonly originalTitle?: string | null
}

/** `items` with the names of their films as the reader chose them. What an
 * item had stands for TMDB's pt-BR title, which is where a written one the
 * Catálogo lacks came from, and stays for a film out of the Catálogo. */
export const withNames = <T extends WrittenTitle>(
  db: Connection,
  items: readonly T[],
  filmOf: (item: T) => string | null,
): Effect.Effect<ReadonlyArray<T & SecondTitle>, SqliteError> =>
  Effect.gen(function* () {
    const ids = new Set(items.flatMap((item) => filmOf(item) ?? []))
    if (ids.size === 0) return items
    const names = yield* db.titleNames
    const rows = yield* db.all(
      `SELECT f.id, ${titleColumnsSql('f')} FROM filmes f
        WHERE f.id IN (SELECT value FROM json_each(?))`,
      JSON.stringify([...ids]),
    )
    const known = new Map(
      rows.map((row) => [text(row, 'id'), namesOfRow(row)] as const),
    )
    return items.map((item) => {
      const film = known.get(filmOf(item) ?? '')
      if (film === undefined) return item
      const { originalTitle, ...named } = filmTitles(film, names, item.title)
      const renamed = {
        ...item,
        ...named,
        ...(item.originalTitle !== undefined && { originalTitle }),
      }
      // A session's written pair can have a second name the reader omits.
      if (named.secondTitle === undefined) delete renamed.secondTitle
      return renamed
    })
  })

/** `withNames` for what has no connection at hand. With no database there is
 * no name to say, and each title stays as it was written. */
export const inReaderNames = <T extends WrittenTitle>(
  items: readonly T[],
  filmOf: (item: T) => string | null,
): Effect.Effect<
  ReadonlyArray<T & SecondTitle>,
  EngineError | SqliteError,
  Sqlite
> =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) => withNames(db, items, filmOf)),
  ).pipe(
    Effect.catchIf(
      (error) =>
        error._tag === 'EngineError' && error.code === 'missing_database',
      () =>
        Effect.as(Effect.logWarning('Reader names', 'missing_database'), items),
    ),
  )

/** The main name of each film of `ids` the Catálogo has. */
export const displayTitlesOf = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<ReadonlyMap<string, string>, SqliteError> =>
  Effect.map(
    namesOf(db, ids),
    (named) => new Map([...named].map(([id, { title }]) => [id, title])),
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
