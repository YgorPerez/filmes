import { joinedLanguage } from '../../catalog/origins.ts'
import {
  entitiesOf,
  entryFilms,
  entryNames,
} from '../../catalog/tmdb-choices.ts'
import { noGenomeSql } from '../../catalog/tag-films.ts'
import { Effect } from 'effect'
import {
  requestLine,
  GENOME_MIN_RELEVANCE,
  MOVIELENS_TAG_MIN_USERS,
} from '../../evidence/ruler.ts'
import { engineError, type Weights } from '../../runtime/EngineError.ts'
import type { Candidate } from '../candidates.ts'
import {
  pass,
  type Constraint,
  type ConstraintModule,
  filmsJson,
  type Pass,
  type StoredConstraint,
  tagDrop,
  drop,
  type Drop,
  type Verdict,
} from '../constraints.ts'
import { casefold, pyStrip } from '../../compat/text.ts'
import { text, textOrNull, LINK_PREDICATE, num } from '../../sqlite/row.ts'
import { listText } from '../../evidence/wording.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { searchKey } from '../../catalog/title.ts'
import {
  resolveMoods,
  type Mood,
  readMoods,
  resolveTags,
  type Tag,
} from '../preferences.ts'
import { Run } from '../../runtime/Run.ts'
import type { TagMinimums } from '../vetoes.ts'
import {
  AGE_SCALE,
  CLASSIND_PROPERTIES,
  type ClassIndRating,
  convertRating,
  convertTmdbRating,
  MPA,
  ratingAge,
  SYSTEM_ORDER,
} from '../../catalog/credits.ts'
import { Omdb, OMDB_NAME } from '../../sources/Source.ts'
import { Tmdb, TMDB_NAME } from '../../sources/Tmdb.ts'

// Ano de lançamento [year]: passes the film released between `since` and `until`, both inclusive
// (`restricoes/ano.py`). A film with no year in the Catálogo is out: nobody can say it is in the range.

export interface YearRequest {
  /** `--desde`: only films released that year or later. */
  readonly since?: number
  /** `--ate`: only films released that year or earlier. */
  readonly until?: number
}

/** The range as it reads: "de 1990 em diante", "até 2015", "entre 2012 e
 * 2016". */
const rangeText = (since: number | null, until: number | null): string => {
  if (until === null) return `de ${since} em diante`
  if (since === null) return `até ${until}`
  return `entre ${since} e ${until}`
}

/** What the films a short list let in despite the range are (#358): "de
 * antes de 1990", "de depois de 2015", "de fora de 2012 a 2016", "de
 * outros anos" (a range of one year, on both sides of it). */
const outsideText = (
  films: ReadonlyArray<Candidate>,
  since: number | null,
  until: number | null,
): string => {
  const before = films.some((f) => since !== null && (f.year ?? 0) < since)
  const after = films.some((f) => until !== null && (f.year ?? 0) > until)
  if (before && !after) return `de antes de ${since}`
  if (after && !before) return `de depois de ${until}`
  return since === until ? 'de outros anos' : `de fora de ${since} a ${until}`
}

const year = (since: number | null, until: number | null): Constraint => {
  const inside = (value: number) =>
    (since === null || value >= since) && (until === null || value <= until)
  const line = (film: Candidate) =>
    requestLine(
      film.id,
      `lançado em ${film.year}, ${rangeText(since, until)}`,
      'IMDb',
      film.imdbDate,
      film.id,
    )
  return {
    name: 'year',
    toJson: () => ({ since, until }),
    stored: () => ({ name: 'year', since, until }),
    result: () => ({}),
    // A film with no year stays out: nobody can say where it falls.
    relaxes: (film) => film.year !== null,
    relaxedText: (films) => outsideText(films, since, until),
    evaluate: (_, films) =>
      Effect.succeed(
        new Map(
          [...films.values()]
            .filter((film) => film.year !== null && inside(film.year))
            .map((film) => [film.id, pass([line(film)])]),
        ),
      ),
  }
}

export const yearModule: ConstraintModule<YearRequest> = {
  name: 'year',
  read: ({ since, until }) =>
    Effect.gen(function* () {
      if (since === undefined && until === undefined) return undefined
      if (since !== undefined && until !== undefined && since > until)
        return yield* engineError(
          'invalid_usage',
          `--desde ${since} depois de --ate ${until}`,
        )
      return year(since ?? null, until ?? null)
    }),
  label: (stored) =>
    rangeText(
      (stored['since'] as number | null | undefined) ?? null,
      (stored['until'] as number | null | undefined) ?? null,
    ),
}

// Idioma original [language] (P364): only when asked, passes the film that has the language asked among its
// original ones (`restricoes/idioma.py`). A film with no language in the Catálogo is out. The request holds by ISO
// code ("pt"), by name ("português") or by QID.

export interface LanguageRequest {
  /** `--idioma`: "pt", "português" or the QID. */
  readonly language?: string
}

const language = (asked: string): Constraint => ({
  name: 'language',
  toJson: () => ({ language: asked }),
  stored: () => ({ name: 'language', language: asked }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const target = casefold(asked)
      // A dialect counts for its language (#3372): "en" and "inglês" take
      // the film that has only "inglês americano".
      const joined = new Set(yield* joinedLanguage(context.db, target))
      const verdicts = new Map<string, Pass>()
      for (const row of yield* context.db.all(
        `SELECT * FROM idiomas_originais
           WHERE filme_id IN (SELECT value FROM json_each(?))
           ORDER BY filme_id, fato_id`,
        filmsJson(films),
      )) {
        const filmId = text(row, 'filme_id')
        if (verdicts.has(filmId)) continue
        const names = [
          textOrNull(row, 'codigo') ?? '',
          text(row, 'rotulo'),
          text(row, 'idioma_id'),
        ].map(casefold)
        if (names.includes(target) || joined.has(text(row, 'idioma_id')))
          verdicts.set(
            filmId,
            pass([
              requestLine(
                filmId,
                `idioma original ${text(row, 'rotulo')}`,
                `${text(row, 'fonte')} P364`,
                textOrNull(row, 'data'),
                text(row, 'fato_id'),
              ),
            ]),
          )
      }
      return verdicts
    }),
})

export const languageModule: ConstraintModule<LanguageRequest> = {
  name: 'language',
  read: ({ language: asked }) =>
    Effect.gen(function* () {
      if (asked === undefined) return undefined
      const stripped = pyStrip(asked)
      if (!stripped)
        return yield* engineError('invalid_usage', '--idioma vazio')
      return language(stripped)
    }),
  label: (stored) => `idioma original: ${String(stored['language'])}`,
}

// Com fulano [with_person] (#649): "algo do Kubrick", "um com a Fernanda Torres". Only the film with one of the
// people asked passes: a direção, roteiro, elenco (any billing, past the first 3 credits too), fotografia or
// produtor edge in `arestas`, or TMDB's credit in one of those roles (#4227). A person with neither is `unknown_target`. It never relaxes when the list
// falls short; the Falta names the people.
//
// In a Session, like the Parecido (#68): the version stores the people, a refazer without `withPeople` keeps them
// (`inherit`), other people replace them and the whole list (`replacesList`: `keep` is ignored, with a warning),
// and `noWithPeople` drops the filter.

export interface WithPersonRequest {
  /** The people's Wikidata QIDs, or TMDB's ids of those only it has (#3820);
   * a film with any of them passes. */
  readonly withPeople?: ReadonlyArray<string>
  /** On a refazer: drops the people the Session had. */
  readonly noWithPeople?: boolean
  /** The Session being redone; `noWithPeople` holds only with it. */
  readonly session?: string | null
}

/** The roles that put a person in a film, as `creditos_tmdb` names them. */
export const PERSON_ROLES = [
  'director',
  'writer',
  'cast',
  'cinematography',
  'producer',
] as const

/** Their edges in `arestas`. */
export const PERSON_PREDICATES: ReadonlyArray<string> = PERSON_ROLES.map(
  (role) => LINK_PREDICATE[role],
)

const isPersonId = (id: string) =>
  /^Q\d+$/u.test(id) || id.startsWith('tmdb-person-')

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : []

/** "com Stanley Kubrick". */
export const withPersonLabel = (names: ReadonlyArray<string>): string =>
  `com ${listText(names)}`

/** The films of the people asked, by an edge of `PERSON_PREDICATES`, by TMDB's
 * credit in `PERSON_ROLES` (#4227) or, for someone only TMDB has, by any of
 * its credits (#3820). */
const filmsWith = (
  db: Connection,
  people: ReadonlyArray<string>,
  films: string,
) =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT DISTINCT filme_id FROM arestas
       WHERE entidade_id IN (SELECT value FROM json_each(?1))
         AND predicado IN (SELECT value FROM json_each(?2))
         AND +filme_id IN (SELECT value FROM json_each(?3))`,
      JSON.stringify(people),
      JSON.stringify(PERSON_PREDICATES),
      films,
    )
    const byCredit = yield* db.all(
      `SELECT DISTINCT c.filme_id FROM json_each(?1) p
       CROSS JOIN itens_tmdb i ON i.item = p.value AND i.tipo = 'person'
       CROSS JOIN creditos_tmdb c ON c.tipo = i.tipo AND c.tmdb_id = i.tmdb_id
       WHERE c.papel IN (SELECT value FROM json_each(?2))`,
      JSON.stringify([...(yield* entitiesOf(db, people)).values()]),
      JSON.stringify(PERSON_ROLES),
    )
    const credited = yield* entryFilms(db, people)
    return new Set([
      ...[...rows, ...byCredit].map((row) => text(row, 'filme_id')),
      ...[...credited.values()].flatMap((found) => [...found]),
    ])
  })

const quoted = (values: ReadonlyArray<string>) =>
  values.map((value) => `'${value}'`).join(', ')

/** SQL: the entity `e` has an edge of `PERSON_PREDICATES`, or TMDB credits it
 * in one of `PERSON_ROLES`. */
export const TAKES_PERSON = `(EXISTS (
  SELECT 1 FROM arestas a WHERE a.entidade_id = e.id
     AND a.predicado IN (${quoted(PERSON_PREDICATES)}))
  OR EXISTS (
  SELECT 1 FROM itens_tmdb i
   CROSS JOIN creditos_tmdb c ON c.tipo = i.tipo AND c.tmdb_id = i.tmdb_id
   WHERE i.item = e.id AND i.tipo = 'person'
     AND c.papel IN (${quoted(PERSON_ROLES)})))`

/** The label of a person `TAKES_PERSON` takes, or only TMDB has and credits
 * here; undefined otherwise. */
const personLabel = (db: Connection, id: string) =>
  Effect.gen(function* () {
    const entry = (yield* entryNames(db, [id])).get(id)
    if (entry !== undefined) return entry
    const row = yield* db.get(
      `SELECT e.rotulo FROM entidades e WHERE e.id = ? AND ${TAKES_PERSON}`,
      id,
    )
    return row === undefined ? undefined : text(row, 'rotulo')
  })

/** Each person's label, in the order asked; fails `unknown_target` on one
 * with none of the roles in the Catálogo. */
const readNames = (db: Connection, people: ReadonlyArray<string>) =>
  Effect.forEach(people, (id) =>
    Effect.gen(function* () {
      const label = yield* personLabel(db, id)
      return (
        label ??
        (yield* engineError('unknown_target', `'${id}' não está no Catálogo`))
      )
    }),
  )

const withPerson = (people: ReadonlyArray<string>): Constraint => {
  // The names are known once `evaluate` has read them, as the Parecido's
  // titles are.
  let names: string[] = []
  return {
    name: 'with_person',
    toJson: () => ({ people: [...people], names: [...names] }),
    stored: () => ({
      name: 'with_person',
      people: [...people],
      names: [...names],
    }),
    result: () => ({}),
    replacesList: (stored) => {
      const before = new Set(strings(stored?.['people']))
      return (
        people.length !== before.size || people.some((id) => !before.has(id))
      )
    },
    evaluate: (context, films) =>
      Effect.gen(function* () {
        names = yield* readNames(context.db, people)
        const found = yield* filmsWith(context.db, people, filmsJson(films))
        return new Map(
          [...found].flatMap((film) =>
            films.has(film) ? [[film, pass()] as const] : [],
          ),
        )
      }),
  }
}

const storedPeople = (stored: StoredConstraint | undefined) =>
  strings(stored?.['people'])

export const withPersonModule: ConstraintModule<WithPersonRequest> = {
  name: 'with_person',
  read: (request) =>
    Effect.gen(function* () {
      if (request.noWithPeople) {
        if (!request.session)
          return yield* engineError(
            'invalid_usage',
            'noWithPeople só vale com uma Sessão: tira as pessoas que a Sessão trazia',
          )
        if (request.withPeople?.length)
          return yield* engineError(
            'invalid_usage',
            'withPeople e noWithPeople juntos: escolha um',
          )
        return undefined
      }
      const people = [...new Set(request.withPeople ?? [])]
      const wrong = people.find((id) => !isPersonId(id))
      if (wrong !== undefined)
        return yield* engineError(
          'invalid_usage',
          `withPeople leva QIDs do Wikidata ou ids tmdb-person-<n> (veio '${wrong}')`,
        )
      return people.length > 0 ? withPerson(people) : undefined
    }),
  label: (stored) => {
    const names = strings(stored['names'])
    return withPersonLabel(names.length > 0 ? names : storedPeople(stored))
  },
  inherit: (request, stored) => {
    if (!stored || request.withPeople?.length || request.noWithPeople)
      return request
    const people = storedPeople(stored)
    return people.length > 0 ? { ...request, withPeople: people } : request
  },
}

// Só de um Clima [only_mood]: "só terror", "só comédia" (#444). Only the film of one of the Climas asked for this
// way stays. A Clima with IMDb genres (`imdb_genres` in moods.toml) keeps the film with one of them, and nothing
// else: its tags are left out, because "creepy" and "suspense" back many a thriller (Seven, The Silence of the
// Lambs), and its Wikidata genres too, which call Seven a horror film. A Clima with no IMDb genre keeps the film
// one of its tags backs as one of the film's own, as the Clima's bonus reads it (#439), a TMDB keyword on a film
// with no genome included (#1404). The Clima asked for pulls the order and never removes a film; this one only
// removes. A name outside `moods.toml` is a warning, as for the Clima, and so is a Clima of popularity (#387),
// which has nothing to keep by.

export interface OnlyMoodRequest {
  /** The only Climas the films may be of, by name. */
  readonly onlyMoods?: ReadonlyArray<string>
}

const marks = (items: ReadonlyArray<unknown>) => items.map(() => '?').join(',')

type Query = readonly [string, ReadonlyArray<string | number>]

const own = (alias: string, source: string, limit: number) =>
  `EXISTS (SELECT 1 FROM posicoes_das_tags p WHERE p.fonte = '${source}' AND p.filme_id = ${alias}.filme_id AND p.tag = ${alias}.tag AND p.posicao <= ${limit})`

/** The films whose TMDB keyword has the search key of one of `tags`, on a
 * film with no genome (#1404): a keyword is one of the film's own tags. */
const keywordQuery = (
  tags: ReadonlyArray<string>,
  among: string,
  params: ReadonlyArray<string>,
): Query => {
  const keys = [...new Set(tags.map(searchKey))]
  return [
    `SELECT filme_id FROM palavras_chave_tmdb k WHERE palavra IN (SELECT palavra FROM palavras_tmdb_no_catalogo WHERE chave IN (${marks(keys)}))${among} AND ${noGenomeSql('k.filme_id')}`,
    [...keys, ...params],
  ]
}

/** How a membership query reads `within`: `wide` (the Candidatos, many)
 * keeps the planner off the film's key and reads the Clima's genres and
 * tags; `few` (one Pessoa's films, #1085) looks each film up by its key. */
type WithinSize = 'wide' | 'few'

/** A query of the ids of the films of one of the Climas (none of
 * popularity), with its parameters: the membership test of "Só de um Clima",
 * which the Galeria's Clima filter shares (#557). With `within`, a JSON array
 * of ids, only among those. */
export const moodMembership = (
  moods: ReadonlyArray<Mood>,
  weights: Weights,
  within?: string,
  size: WithinSize = 'wide',
): {
  readonly sql: string
  readonly params: ReadonlyArray<string | number>
} => {
  const genres = [...new Set(moods.flatMap((mood) => mood.imdbGenres))]
  const tags = [
    ...new Set(
      moods
        .filter((mood) => mood.imdbGenres.length === 0)
        .flatMap((mood) => mood.tags),
    ),
  ]
  const among =
    within === undefined
      ? ''
      : ` AND ${size === 'wide' ? '+' : ''}filme_id IN (SELECT value FROM json_each(?))`
  const withinParams = within === undefined ? [] : [within]
  const queries: Query[] = []
  if (genres.length > 0)
    queries.push([
      `SELECT filme_id FROM generos_imdb WHERE genero IN (${marks(genres)})${among}`,
      [...genres, ...withinParams],
    ])
  if (tags.length > 0)
    queries.push(
      [
        `SELECT filme_id FROM genoma g WHERE relevancia >= ? AND tag IN (${marks(tags)})${among} AND ${own('g', 'genoma', weights.mood.genome_own_tags)}`,
        [GENOME_MIN_RELEVANCE, ...tags, ...withinParams],
      ],
      [
        `SELECT filme_id FROM tags_movielens t WHERE usuarios >= ? AND tag IN (${marks(tags)})${among} AND ${own('t', 'tags_movielens', weights.mood.movielens_own_tags)}`,
        [MOVIELENS_TAG_MIN_USERS, ...tags, ...withinParams],
      ],
      [
        `SELECT filme_id FROM tags_do_modelo WHERE confianca >= ? AND tag IN (${marks(tags)})${among}`,
        [weights.model_tags.min_removal, ...tags, ...withinParams],
      ],
      keywordQuery(tags, among, withinParams),
    )
  if (queries.length === 0)
    return { sql: 'SELECT NULL AS filme_id WHERE 0', params: [] }
  return {
    sql: queries.map(([sql]) => sql).join(' UNION '),
    params: queries.flatMap(([, params]) => params),
  }
}

/** The queries for the films (among `within`, a JSON list, when given)
 * that one of `tags` backs as one of their own (#439), as a Tag do modelo
 * from `min_removal` or as a TMDB keyword on a film with no genome (#1404): what keeps a film in "só de um Clima", in "só
 * de uma tag" (#587) and in the list filters (#988). None without tags. */
const ownTagQueries = (
  tags: ReadonlyArray<string>,
  within: string | undefined,
  weights: Weights,
): ReadonlyArray<Query> => {
  if (tags.length === 0) return []
  const among =
    within === undefined
      ? ''
      : ' AND +filme_id IN (SELECT value FROM json_each(?))'
  const at = within === undefined ? [] : [within]
  return [
    [
      `SELECT filme_id FROM genoma g WHERE relevancia >= ? AND tag IN (${marks(tags)})${among} AND ${own('g', 'genoma', weights.mood.genome_own_tags)}`,
      [GENOME_MIN_RELEVANCE, ...tags, ...at],
    ],
    [
      `SELECT filme_id FROM tags_movielens t WHERE usuarios >= ? AND tag IN (${marks(tags)})${among} AND ${own('t', 'tags_movielens', weights.mood.movielens_own_tags)}`,
      [MOVIELENS_TAG_MIN_USERS, ...tags, ...at],
    ],
    [
      `SELECT filme_id FROM tags_do_modelo WHERE confianca >= ? AND tag IN (${marks(tags)})${among}`,
      [weights.model_tags.min_removal, ...tags, ...at],
    ],
    keywordQuery(tags, among, at),
  ]
}

/** The films any of `queries` gives. */
const filmsOf = (
  db: Connection,
  queries: ReadonlyArray<Query>,
): Effect.Effect<Set<string>, SqliteError> =>
  Effect.gen(function* () {
    const out = new Set<string>()
    for (const [sql, params] of queries)
      for (const row of yield* db.all(sql, ...params))
        out.add(text(row, 'filme_id'))
    return out
  })

/** The films among `within` (a JSON array of film IDs) of one of the
 * Climas; the Estatísticas count a Clima's films by it too (#618). */
export const moodFilms = (
  db: Connection,
  moods: ReadonlyArray<Mood>,
  weights: Weights,
  within: string,
  size: WithinSize = 'wide',
): Effect.Effect<Set<string>, SqliteError> =>
  Effect.gen(function* () {
    const { sql, params } = moodMembership(moods, weights, within, size)
    const rows = yield* db.all(sql, ...params)
    return new Set(rows.map((row) => text(row, 'filme_id')))
  })

/** "só assustador", "só pra rir ou romântico". */
export const onlyMoodLabel = (names: ReadonlyArray<string>): string =>
  `só ${names.join(' ou ')}`

const onlyMood = (names: ReadonlyArray<string>): Constraint => ({
  name: 'only_mood',
  toJson: () => ({ moods: [...names] }),
  stored: () => ({ name: 'only_mood', moods: [...names] }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const resolved = yield* resolveMoods(names)
      const run = yield* Run
      for (const warning of resolved.warnings) yield* run.warn(warning)
      for (const mood of resolved.moods.filter((m) => m.popularity !== null))
        yield* run.warn(
          `o Clima '${mood.name}' só puxa a ordem e não tira filme.`,
        )
      const moods = resolved.moods.filter((m) => m.popularity === null)
      if (moods.length === 0)
        return new Map([...films.keys()].map((id) => [id, pass()]))
      const keep = yield* moodFilms(
        context.db,
        moods,
        context.weights,
        filmsJson(films),
      )
      return new Map(
        [...films.keys()]
          .filter((id) => keep.has(id))
          .map((id) => [id, pass()]),
      )
    }),
})

export const onlyMoodModule: ConstraintModule<OnlyMoodRequest> = {
  name: 'only_mood',
  read: (request) =>
    Effect.succeed(
      request.onlyMoods && request.onlyMoods.length > 0
        ? onlyMood([...new Set(request.onlyMoods)])
        : undefined,
    ),
  label: (stored) =>
    onlyMoodLabel(
      Array.isArray(stored['moods']) ? stored['moods'].map(String) : [],
    ),
}

/** How the Leitura do pedido labels the Climas it read as the only ones. */

// Nada de um Clima [no_mood]: "nada de terror", "sem comédia" (#272). The film of a Clima the Dono turned away is
// out: one of the Clima's Wikidata genres (the `genero` edges, as the Clima's bonus reads them), or one of its tags
// with the `[tag_vetoes]` minimums (relevance in the Tag Genome or users in MovieLens' tags.csv, or a Tag do
// modelo's confidence, #390), the same as a Veto by group. The Clima asked for pulls the order and never removes a
// film; this one only removes. A name outside `moods.toml` is a warning, as for the Clima, and so is a Clima of
// popularity (#387), which has nothing to remove by.

export interface NoMoodRequest {
  /** The Climas turned away, by name. */
  readonly noMoods?: ReadonlyArray<string>
}

/** The films among `films` with one of the Climas' genres or tags, each
 * with the first tag (or the genre's label) that marks it. */
const marked = (
  db: Connection,
  moods: ReadonlyArray<Mood>,
  minimums: TagMinimums,
  films: ReadonlyMap<string, Candidate>,
): Effect.Effect<Map<string, string>, SqliteError> =>
  Effect.gen(function* () {
    const tags = [...new Set(moods.flatMap((mood) => mood.tags))]
    const genres = [...new Set(moods.flatMap((mood) => mood.genres))]
    const within = filmsJson(films)
    const queries: Array<[string, ReadonlyArray<string | number>]> = [
      [
        `SELECT filme_id, tag FROM genoma WHERE relevancia >= ? AND tag IN (${marks(tags)}) AND +filme_id IN (SELECT value FROM json_each(?)) ORDER BY relevancia DESC, tag`,
        [minimums.tag_vetoes.min_relevance, ...tags, within],
      ],
      [
        `SELECT filme_id, tag FROM tags_movielens WHERE usuarios >= ? AND tag IN (${marks(tags)}) AND +filme_id IN (SELECT value FROM json_each(?)) ORDER BY usuarios DESC, tag`,
        [minimums.tag_vetoes.min_users, ...tags, within],
      ],
      [
        `SELECT filme_id, tag FROM tags_do_modelo WHERE confianca >= ? AND tag IN (${marks(tags)}) AND +filme_id IN (SELECT value FROM json_each(?)) ORDER BY confianca DESC, tag`,
        [minimums.model_tags.min_removal, ...tags, within],
      ],
      [
        `SELECT a.filme_id, coalesce(e.rotulo, a.entidade_id) AS tag FROM arestas a LEFT JOIN entidades e ON e.id = a.entidade_id WHERE a.predicado = 'genero' AND a.entidade_id IN (${marks(genres)}) AND +a.filme_id IN (SELECT value FROM json_each(?)) ORDER BY tag`,
        [...genres, within],
      ],
    ]
    const out = new Map<string, string>()
    for (const [sql, params] of queries)
      for (const row of yield* db.all(sql, ...params))
        if (!out.has(text(row, 'filme_id')))
          out.set(text(row, 'filme_id'), text(row, 'tag'))
    return out
  })

/** A Clima of popularity has no tags or genres to remove by (#387): it
 * stays out of the Restrição, and the warning names its opposite. */
const popularityWarning = (
  mood: Mood,
  vocabulary: ReadonlyArray<Mood>,
): string => {
  const opposite = vocabulary.find(
    (m) => m.popularity !== null && m.popularity !== mood.popularity,
  )
  return (
    `o Clima '${mood.name}' só puxa a ordem e não tira filme` +
    (opposite ? `; peça o Clima ${opposite.name}.` : '.')
  )
}

/** "nada assustador", "nada leve nem tenso". */
export const noMoodLabel = (names: ReadonlyArray<string>): string =>
  `nada ${names.join(' nem ')}`

const noMood = (names: ReadonlyArray<string>): Constraint => ({
  name: 'no_mood',
  byTag: true,
  toJson: () => ({ moods: [...names] }),
  stored: () => ({ name: 'no_mood', moods: [...names] }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const resolved = yield* resolveMoods(names)
      const run = yield* Run
      for (const warning of resolved.warnings) yield* run.warn(warning)
      const vocabulary = yield* readMoods
      for (const mood of resolved.moods.filter((m) => m.popularity !== null))
        yield* run.warn(popularityWarning(mood, vocabulary))
      const moods = resolved.moods.filter((m) => m.popularity === null)
      const out =
        moods.length === 0
          ? new Map<string, string>()
          : yield* marked(context.db, moods, context.weights, films)
      return new Map(
        [...films.keys()].map((id) => {
          const tag = out.get(id)
          return [id, tag === undefined ? pass() : tagDrop(tag)]
        }),
      )
    }),
})

export const noMoodModule: ConstraintModule<NoMoodRequest> = {
  name: 'no_mood',
  read: (request) =>
    Effect.succeed(
      request.noMoods && request.noMoods.length > 0
        ? noMood([...new Set(request.noMoods)])
        : undefined,
    ),
  label: (stored) =>
    noMoodLabel(
      Array.isArray(stored['moods']) ? stored['moods'].map(String) : [],
    ),
}

/** How the Leitura do pedido labels the Climas it read as turned away. */

// Só de uma tag [only_tag] (#587): "só enemies to lovers", "só heist". Only the film one of the tags of `onlyTags`
// backs stays, by the rules of the tag's bonus (`signals/tags.ts`): one of the film's own tags in the Tag Genome or
// MovieLens (`[mood] genome_own_tags`, `movielens_own_tags`), a Wikidata genre edge or an IMDb genre. A Tag do
// modelo removes from `[model_tags] min_removal`, as everywhere else (#390). It never relaxes: a short list says,
// in the Falta, which tag ran out. A name outside the vocabulary is a warning and keeps every film.

export interface OnlyTagRequest {
  /** The only tags the films may have, by English name or pt-BR label. */
  readonly onlyTags?: ReadonlyArray<string>
}

const tagsMarks = (items: ReadonlyArray<unknown>) =>
  items.map(() => '?').join(',')

/** The queries of the films (among `within`, a JSON list, when given) one
 * of the Tags backs: "só de uma tag" and the list filters (#988) keep by
 * them. */
export const tagMembership = (
  tags: ReadonlyArray<Tag>,
  weights: Weights,
  within?: string,
): ReadonlyArray<readonly [string, ReadonlyArray<string | number>]> => {
  const among =
    within === undefined
      ? ''
      : ' AND +filme_id IN (SELECT value FROM json_each(?))'
  const at = within === undefined ? [] : [within]
  const names = [
    ...new Set(tags.flatMap((t) => [...t.genome, ...t.movielens, ...t.tmdb])),
  ]
  const genres = [...new Set(tags.flatMap((t) => t.genres))]
  const imdb = [...new Set(tags.flatMap((t) => t.imdbGenres))]
  const queries = [...ownTagQueries(names, within, weights)]
  if (genres.length > 0)
    queries.push([
      `SELECT filme_id FROM arestas WHERE predicado = 'genero' AND entidade_id IN (${tagsMarks(genres)})${among}`,
      [...genres, ...at],
    ])
  if (imdb.length > 0)
    queries.push([
      `SELECT filme_id FROM generos_imdb WHERE genero IN (${tagsMarks(imdb)})${among}`,
      [...imdb, ...at],
    ])
  return queries
}

/** The films among `films` one of the Tags backs. */
const kept = (
  db: Connection,
  tags: ReadonlyArray<Tag>,
  weights: Weights,
  films: ReadonlyMap<string, Candidate>,
): Effect.Effect<Set<string>, SqliteError> =>
  filmsOf(db, tagMembership(tags, weights, filmsJson(films)))

/** "só a tag heist", "só as tags heist ou time loop". */
export const onlyTagLabel = (names: ReadonlyArray<string>): string =>
  `só ${names.length === 1 ? 'a tag' : 'as tags'} ${names.join(' ou ')}`

const onlyTag = (names: ReadonlyArray<string>): Constraint => ({
  name: 'only_tag',
  toJson: () => ({ tags: [...names] }),
  stored: () => ({ name: 'only_tag', tags: [...names] }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const resolved = yield* resolveTags(context.db, names)
      const run = yield* Run
      for (const warning of resolved.warnings) yield* run.warn(warning)
      if (resolved.tags.length === 0)
        return new Map([...films.keys()].map((id) => [id, pass()]))
      const keep = yield* kept(
        context.db,
        resolved.tags,
        context.weights,
        films,
      )
      return new Map(
        [...films.keys()]
          .filter((id) => keep.has(id))
          .map((id) => [id, pass()]),
      )
    }),
})

export const onlyTagModule: ConstraintModule<OnlyTagRequest> = {
  name: 'only_tag',
  read: (request) =>
    Effect.succeed(
      request.onlyTags && request.onlyTags.length > 0
        ? onlyTag([...new Set(request.onlyTags)])
        : undefined,
    ),
  label: (stored) =>
    onlyTagLabel(
      Array.isArray(stored['tags']) ? stored['tags'].map(String) : [],
    ),
}

/** How the Leitura do pedido labels the tags it read as the only ones. */

// Tag pedida [tag] (#587): "tipo enemies to lovers", "com a tag heist". The tags of `tags` pull the order
// (`signals/tags.ts`) and remove no film; this file only keeps them in the Session version's `context.constraints`,
// so a refazer asks for them again (`sessionRedoRequest`) and the Cartaz's top says them. Every film passes.

export interface TagRequest {
  /** Tags or subgenres of the tag vocabulary (`searchTags`), by English
   * name or pt-BR label: each pulls the film it backs. */
  readonly tags?: ReadonlyArray<string>
}

export const tagLabel = (names: ReadonlyArray<string>): string =>
  `${names.length === 1 ? 'tag' : 'tags'} ${names.join(', ')}`

const tag = (names: ReadonlyArray<string>): Constraint => ({
  name: 'tag',
  toJson: () => ({ tags: [...names] }),
  stored: () => ({ name: 'tag', tags: [...names] }),
  result: () => ({}),
  evaluate: (_context, films) =>
    Effect.succeed(new Map([...films.keys()].map((id) => [id, pass()]))),
})

export const tagModule: ConstraintModule<TagRequest> = {
  name: 'tag',
  read: (request) =>
    Effect.succeed(
      request.tags && request.tags.length > 0
        ? tag([...new Set(request.tags)])
        : undefined,
    ),
  label: (stored) =>
    tagLabel(Array.isArray(stored['tags']) ? stored['tags'].map(String) : []),
}

/** How the Leitura do pedido labels the tags it read. */

// Tem criança [child]: passes the film whose rating is at most the age of the youngest child. "Tem criança" with no
// age holds as L (`restricoes/crianca.py`).
//
// The chain (#15): IMDb's isAdult removes the film; else ClassInd holds (Wikidata's, else TMDB's BR certification,
// #568); else the highest rating among the other systems, converted (`faixas_etarias`); else OMDb's `Rated`, asked
// only for the films that would reach the top `on_demand_reach` and converted by the MPA row. A Série de TV [show]
// asks TMDB's content rating instead of OMDb (#510), BR then US (`convertTmdbRating`). With no rating at all, the
// title is out.
//
// The age comes from the request, or from a Presente who is a child (`birth_year:` on her file, #1116), which the
// Session fills in by itself when the request says nothing (`sessions/present-child.ts`). `child: false` turns that
// off for the night: the version stores `{name: child, off: true}`, every film passes, and a refazer keeps it off.

const MAX_CHILD_AGE = 17

export interface ChildRequest {
  /** `--crianca [IDADE]`: the youngest child's age; 0 when given with no
   * age. `false`: off for the night, even with a child among the
   * Presentes (#1116). */
  readonly child?: number | false
}

/** Whether a stored `child` is the one turned off (#1116). */
export const childOff = (stored: StoredConstraint | undefined): boolean =>
  (stored as (StoredConstraint & { off?: unknown }) | undefined)?.off === true

/** Turned off for the night: every film passes, and the version stores
 * that it is off. */
const off: Constraint = {
  name: 'child',
  toJson: () => ({ off: true }),
  stored: () => ({ name: 'child', off: true }),
  result: () => ({}),
  evaluate: (_context, films) =>
    Effect.succeed(new Map([...films.keys()].map((id) => [id, pass()]))),
}

interface RatingRow {
  readonly factId: string
  readonly rating: string
  readonly age: number
  readonly system: string
  readonly property: string
  readonly label: string
  readonly converted: boolean
  readonly source: string
  readonly date: string
}

/** ClassInd beats any other system; among the others, the highest rating
 * holds; on a tie, the first system in Python's order. */
const beats = (next: RatingRow, current: RatingRow): boolean => {
  const nextClassInd = CLASSIND_PROPERTIES.has(next.property)
  const currentClassInd = CLASSIND_PROPERTIES.has(current.property)
  if (nextClassInd !== currentClassInd) return nextClassInd
  if (next.age !== current.age) return next.age > current.age
  return (
    SYSTEM_ORDER.indexOf(next.system) < SYSTEM_ORDER.indexOf(current.system)
  )
}

/** A rating to judge, with the Fact it comes from. */
interface Judged {
  readonly rating: string
  readonly system: string
  readonly label: string
  readonly converted: boolean
  readonly source: string
  readonly date: string
  readonly factId: string
}

/** The film's line: "classificação L (MPA G convertida)". */
const childLine = (rating: string, from: string) =>
  `classificação ${rating} (${from})`

const CHILD_LINE = /^classificação (L|6|10|12|14|16|18) \((.+)\)$/u

/** The rating that let a film into a Session with a child, as the card
 * shows it (#1094): the badge, a "6" rounded up to 10 as every badge is,
 * and where it came from, "ClassInd" or "convertida do MPA G". */
export interface ChildRating {
  readonly rating: ClassIndRating
  readonly from: string
}

/** Where each converted system rates, in Portuguese, so the badge's "de
 * onde" reads to a parent who never heard of the FSK (#1222). */
const SYSTEM_COUNTRY: ReadonlyArray<readonly [string, string]> = [
  ['TV Parental Guidelines', 'EUA'],
  ['MPA', 'EUA'],
  ['BBFC', 'Reino Unido'],
  ['FSK', 'Alemanha'],
  ['Kijkwijzer', 'Países Baixos'],
  ['Medierådet', 'Dinamarca'],
  ['EIRIN', 'Japão'],
  ['CNC', 'França'],
]

/** "convertida do FSK 6 (Alemanha)": the label and, when known, its
 * country. */
const convertedFrom = (label: string) => {
  const country = SYSTEM_COUNTRY.find(([system]) =>
    label.startsWith(`${system} `),
  )?.[1]
  return `convertida do ${label}${country === undefined ? '' : ` (${country})`}`
}

/** A film line read back as the child's rating, or `undefined` when it is
 * another line. */
export const childRatingOf = (line: string): ChildRating | undefined => {
  const match = CHILD_LINE.exec(line)
  if (!match) return undefined
  const rating = match[1] as (typeof AGE_SCALE)[number]
  const from = match[2]!
  const converted = /^(.+) convertida$/u.exec(from)
  return {
    rating: rating === '6' ? '10' : rating,
    from: converted ? convertedFrom(converted[1]!) : from,
  }
}

/** The line's "de onde": the system, or the label converted. */
const fromOf = ({
  system,
  label,
  converted,
}: Pick<Judged, 'system' | 'label' | 'converted'>) => {
  // Some systems already put their name in the label ("FSK 6"); others do
  // not ("12A" of the BBFC).
  const fullLabel = label.startsWith(`${system} `)
    ? label
    : `${system} ${label}`
  return converted ? `${fullLabel} convertida` : system
}

const judge = (age: number, filmId: string, judged: Judged): Pass | Drop => {
  const { rating } = judged
  if (ratingAge(rating) > age) return drop()
  const from = fromOf(judged)
  return pass([
    requestLine(
      filmId,
      childLine(rating, from),
      judged.source,
      judged.date,
      judged.factId,
    ),
  ])
}

/** Film → the rating that holds among its stored ones. */
const readRatings = (
  db: Connection,
  films: ReadonlyArray<string>,
): Effect.Effect<ReadonlyMap<string, RatingRow>, SqliteError> =>
  Effect.gen(function* () {
    const ratings = new Map<string, RatingRow>()
    for (const row of yield* db.all(
      `SELECT * FROM faixas_etarias
             WHERE filme_id IN (SELECT value FROM json_each(?))
             ORDER BY filme_id, fato_id`,
      JSON.stringify(films),
    )) {
      const next: RatingRow = {
        factId: text(row, 'fato_id'),
        rating: text(row, 'faixa'),
        age: num(row, 'idade'),
        system: text(row, 'sistema'),
        property: text(row, 'propriedade'),
        label: text(row, 'rotulo'),
        converted: num(row, 'convertida') !== 0,
        source: text(row, 'fonte'),
        date: text(row, 'data'),
      }
      const filmId = text(row, 'filme_id')
      const current = ratings.get(filmId)
      if (current === undefined || beats(next, current))
        ratings.set(filmId, next)
    }
    return ratings
  })

/** The rating another country's system gives a film the Catálogo has no
 * ClassInd for, as the child Restrição would read it and the card says it
 * (#1222): the Ficha shows it. Null with ClassInd, or with none stored. */
export const convertedRatings = (db: Connection, films: readonly string[]) =>
  Effect.map(
    readRatings(db, films),
    (ratings) =>
      (film: string): ChildRating | null => {
        const row = ratings.get(film)
        if (row === undefined || !row.converted) return null
        return childRatingOf(childLine(row.rating, fromOf(row))) ?? null
      },
  )

/** A show's verdict by its TMDB content rating; out with none. */
const showRating = (age: number, showId: string) =>
  Effect.gen(function* () {
    const answer = yield* (yield* Tmdb).contentRating(showId)
    const converted =
      answer === undefined
        ? undefined
        : convertTmdbRating(answer.country, answer.label)
    if (answer === undefined || converted === undefined) return drop()
    const [system, rating] = converted
    return judge(age, showId, {
      rating,
      system,
      label: answer.label,
      converted: answer.country !== 'BR',
      source: TMDB_NAME,
      date: answer.date,
      factId: answer.factId,
    })
  })

const child = (age: number): Constraint => {
  const maxRating = AGE_SCALE.filter((r) => ratingAge(r) <= age).at(-1)

  return {
    name: 'child',
    toJson: () => ({ age, maxAgeRating: maxRating }),
    stored: () => ({ name: 'child', age, max_age_rating: maxRating }),
    result: () => ({}),
    evaluate: (context, films) =>
      Effect.gen(function* () {
        // `adultos` is a few hundred rows: read whole, it costs less than
        // building the `json_each` list.
        const adults = new Set(
          (yield* context.db.all('SELECT filme_id FROM adultos')).map((row) =>
            text(row, 'filme_id'),
          ),
        )
        const ratings = yield* readRatings(context.db, [...films.keys()])
        return new Map<string, Verdict>(
          [...films.keys()].map((filmId) => {
            if (adults.has(filmId)) return [filmId, drop()]
            const row = ratings.get(filmId)
            if (row === undefined) return [filmId, 'pending']
            return [
              filmId,
              judge(age, filmId, {
                rating: row.rating,
                system: row.system,
                label: row.label,
                converted: row.converted,
                source: `${row.source} ${row.property}`,
                date: row.date,
                factId: row.factId,
              }),
            ]
          }),
        )
      }),
    resolve: (_, film, consult) =>
      Effect.gen(function* () {
        if (!consult) return drop()
        if (film.kind === 'show') return yield* showRating(age, film.id)
        const answer = yield* (yield* Omdb).ageRating(film.id)
        if (answer === undefined) return drop()
        const converted = convertRating(MPA, answer.rated)
        if (converted === undefined) return drop()
        const [system, rating] = converted
        return judge(age, film.id, {
          rating,
          system,
          label: answer.rated,
          converted: true,
          source: OMDB_NAME,
          date: answer.date,
          factId: answer.factId,
        })
      }),
  }
}

export const childModule: ConstraintModule<ChildRequest> = {
  name: 'child',
  read: ({ child: age }) =>
    Effect.gen(function* () {
      if (age === undefined) return undefined
      if (age === false) return off
      if (!(age >= 0 && age <= MAX_CHILD_AGE))
        return yield* engineError(
          'invalid_usage',
          `--crianca: idade de 0 a ${MAX_CHILD_AGE} (sem idade vale L)`,
        )
      return child(age)
    }),
  label: (stored) => {
    if (childOff(stored)) return 'sem limite de idade'
    const age = stored['age']
    return typeof age === 'number' && age !== 0
      ? `com criança de ${age} anos`
      : 'com criança'
  },
}
