import { Effect, Schema } from 'effect'
import {
  factId,
  pyInt,
  casefold,
  pyStrip,
  pythonError,
  compareTuple,
  type PyOrderable,
  truncate2,
  pySum,
} from '../compat/text.ts'
import {
  makeEvidence,
  type Evidence,
  eraStrength,
  type RatingScale,
  type Link,
  MOVIELENS_TAG_MIN_USERS,
  GENOME_MIN_RELEVANCE,
  genomeStrength,
  moodGenreStrength,
  movielensTagStrength,
  tmdbKeywordStrength,
  STRENGTHS,
  popularityStrength,
} from '../evidence/ruler.ts'
import {
  Environment,
  type EngineError,
  type Weights,
  engineError,
} from '../runtime/EngineError.ts'
import { PY_WHITESPACE_CLASS } from '../compat/utf8.ts'
import {
  type GenreLabel,
  searchKey,
  labelAsIs,
  portugueseLabelSql,
} from '../catalog/title.ts'
import type { DataStore } from '../data/DataStore.ts'
import {
  type Connection,
  type SqliteError,
  Sqlite,
  type Row,
} from '../sqlite/Sqlite.ts'
import { isShownSql } from '../catalog/shown-entry.ts'
import { among, noGenomeSql, passing, tagFilms } from '../catalog/tag-films.ts'
import type { Candidate } from './candidates.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { text, num } from '../sqlite/row.ts'
import { integerText, tmdbKeywordText } from '../evidence/wording.ts'
import { cachedRead } from '../runtime/Run.ts'
import { aniListTags } from '../sources/AniList.ts'

// Aclamado ↔ Tanto faz (#1007, map #985): how much the film's acclaim weighs. The step's number multiplies the
// film's own bonuses for acclaim, the film lines of the signals marked `acclaim` (IMDb rating) and the critics' score: ×2 at the Aclamado end, ×1 at the default, ×0 at Tanto faz. It only reorders: the
// minimum IMDb rating and votes still remove films, and the utility does not change.

const acclaim: Slider<'acclaim'> = { name: 'acclaim' }

/** The multiplier on the round's acclaim bonuses. */
export const acclaimMultiplier = (round: Round): number =>
  round.panel.get(acclaim.name) ?? 1

// Conhecido do gosto ↔ Descoberta (#488): the share of the list that goes to Apostas (`bet.ts`), never a filter.
// Off the default step, the bottom `round(share × count)` places are Aposta places; at the default step the one
// Aposta of `[bet] position` holds, as before the panel. The places are read by `recommend.ts` (`betPlaces`); the
// slider adds no film line.

const discovery: Slider<'discovery'> = { name: 'discovery' }

/** The Aposta places of a list of `count` films: `share` of them from the
 * bottom, or `[bet] position` alone at the default step (`share`
 * undefined). A position of 0 turns the Aposta off at the default step. */
export const betPlaces = (
  count: number,
  position: number,
  share: number | undefined,
): ReadonlyArray<number> => {
  if (share === undefined)
    return position > 0 && count >= position ? [position] : []
  const slots = Math.min(Math.round(share * count), count)
  return Array.from({ length: slots }, (_, i) => count - slots + 1 + i)
}

// Novo ↔ Clássico (#486): a bonus on the Regra's score for the film's year, never a filter. A positive number pulls
// the films from `new_from` on, a negative one those up to `classic_until` (its table in `config/panel.toml`), the
// first year for ±1 and the second for ±2; the bonus is `weight` times the number. A film without a year gets
// nothing, and the year Restrição is not relaxed by this.

const Years = Schema.Tuple([Schema.Int, Schema.Int])

const EraToml = Schema.Struct({
  era: Schema.Struct({
    weight: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
    new_from: Years,
    classic_until: Years,
  }),
})

type Era = (typeof EraToml.Type)['era']

/** The `fato_id` prefix of the line. */
const ERA_TABLE = 'era'

/** Whether the film's year is the one the number asks for. */
const answers = (year: number, value: number, era: Era): boolean => {
  const reach = Math.min(Math.abs(value), 2) === 1 ? 0 : 1
  return value > 0
    ? year >= era.new_from[reach]
    : year <= era.classic_until[reach]
}

const eraLines = (round: Round, value: number, era: Era): Evidence[] => {
  const end = value > 0 ? 'novo' : 'clássico'
  const out: Evidence[] = []
  for (const [filmId, film] of round.candidates) {
    if (film.year === null || !answers(film.year, value, era)) continue
    out.push(
      makeEvidence({
        person: null,
        filmId,
        text: `de ${film.year}, pedido ${end}`,
        source: 'IMDb',
        date: film.imdbDate,
        strength: eraStrength(),
        kind: 'metadata',
        factId: factId(ERA_TABLE, filmId, pyInt(value)),
        base: era.weight * Math.abs(value),
        countsAsFact: false,
      }),
    )
  }
  return out
}

const era: Slider<'era'> = {
  name: 'era',
  forFilm: (round: Round, value: number) =>
    Effect.gen(function* () {
      if (value === 0) return []
      const { era } = yield* (yield* Environment).readConfig('panel', EraToml)
      return era.weight === 0 ? [] : eraLines(round, value, era)
    }),
}

// Justo com o grupo ↔ Maioria (#1007, map #985): how much the Satisfação weighs in a group. The step's number
// multiplies `[satisfaction] factor` of `config/weights.toml` (0.25): ×2 at the Justo end, ×1 at the default, ×0 at
// Maioria, where who is behind weighs as much as everyone else. Only the default Regra weighs the Satisfação, so
// only it moves.

const fairness: Slider<'fairness'> = { name: 'fairness' }

/** The multiplier on `[satisfaction] factor`. */
export const fairnessMultiplier = (round: Round): number =>
  round.panel.get(fairness.name) ?? 1

// The fixed vocabulary of Climas [moods], in `moods.toml` (`recomendacao/climas.py`). A Clima is asked for by name,
// with no difference of case or accent ("Ação", "acao"). A name outside the vocabulary is not an error: it comes
// back as a warning and the recommendation goes on without it, because a Clima only pulls the order.

export interface Mood {
  readonly name: string
  /** MovieLens tags, in lowercase as the tables store them. */
  readonly tags: ReadonlyArray<string>
  /** Wikidata genre QIDs, as the `genero` edges. */
  readonly genres: ReadonlyArray<string>
  /** IMDb genres, as `generos_imdb`: what "só de" this Clima keeps
   * (`only_mood`, #444). */
  readonly imdbGenres: ReadonlyArray<string>
  /** IMDb genres the film needs for the Clima's tags to back it (#530);
   * empty, any film. */
  readonly tagGenres: ReadonlyArray<string>
  /** A Clima of the film's popularity (#387): it pulls by the IMDb votes,
   * up for `known`, down for `unknown`, and has no tags or genres. */
  readonly popularity: Popularity | null
}

const Popularity = Schema.Literals(['known', 'unknown'])
type Popularity = typeof Popularity.Type

const MoodsToml = Schema.Record(
  Schema.String,
  Schema.Struct({
    tags: Schema.optionalKey(Schema.Array(Schema.String)),
    genres: Schema.optionalKey(Schema.Array(Schema.String)),
    imdb_genres: Schema.optionalKey(Schema.Array(Schema.String)),
    tag_genres: Schema.optionalKey(Schema.Array(Schema.String)),
    popularity: Schema.optionalKey(Popularity),
  }),
)

/** Every Clima, in the file's order. */
export const readMoods: Effect.Effect<
  ReadonlyArray<Mood>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const table = yield* (yield* Environment).readConfig('moods', MoodsToml)
  return Object.entries(table).map(([name, mood]) => ({
    name,
    tags: (mood.tags ?? []).map((tag) => tag.toLowerCase()),
    genres: mood.genres ?? [],
    imdbGenres: mood.imdb_genres ?? [],
    tagGenres: mood.tag_genres ?? [],
    popularity: mood.popularity ?? null,
  }))
})

/** Whether a code point has a nonzero canonical combining class (Python's
 * `unicodedata.combining`). JavaScript does not expose the class, but NFD's
 * canonical reordering does: a mark with class above 1 moves after a
 * following class-1 mark (U+0334), and one below 240 moves before a
 * preceding class-240 mark (U+0345). A starter (class 0) moves in neither.
 * Only for a code point NFD leaves alone, as NFKD's output is; checked
 * against Python 3.12 on every such code point (the 46 that differ are
 * newer than its Unicode 15.0). */
const isCombining = (char: string): boolean =>
  `a${char}\u{334}`.normalize('NFD') !== `a${char}\u{334}` ||
  `a\u{345}${char}`.normalize('NFD') !== `a\u{345}${char}`

const PY_WHITESPACE = new RegExp(`${PY_WHITESPACE_CLASS}+`, 'u')

/** The name as the vocabulary is matched: casefolded, without accents, with
 * hyphens as spaces and one space between words. */
const moodKey = (name: string): string =>
  pyStrip(
    Array.from(casefold(name).normalize('NFKD'))
      .filter((char) => !isCombining(char))
      .join('')
      .replaceAll('-', ' '),
  )
    .split(PY_WHITESPACE)
    .filter((word) => word !== '')
    .join(' ')

/** The Climas asked for, each once in the order asked, and a warning for
 * each name outside the vocabulary. */
export const resolveMoods = (
  asked: ReadonlyArray<string>,
): Effect.Effect<
  { readonly moods: ReadonlyArray<Mood>; readonly warnings: string[] },
  EngineError,
  Environment
> =>
  Effect.gen(function* () {
    const vocabulary = new Map<string, Mood>()
    for (const mood of yield* readMoods)
      vocabulary.set(moodKey(mood.name), mood)
    const moods: Mood[] = []
    const warnings: string[] = []
    for (const name of asked) {
      const mood = vocabulary.get(moodKey(name))
      if (mood === undefined) {
        const names = [...vocabulary.values()].map((m) => m.name).join(', ')
        warnings.push(
          `o Clima '${pyStrip(name)}' não está no vocabulário e ficou de fora. Os Climas são ${names}.`,
        )
      } else if (!moods.includes(mood)) {
        moods.push(mood)
      }
    }
    return { moods, warnings }
  })

// The other SQL guard of the similarity data of map #1401 (`catalog/tag-films.ts` has the genome's): a TMDB
// recommendation counts only between films with no MovieLens neighbour row (#1406).

/** SQL: none of `films` has a MovieLens neighbour row, as seed or as
 * neighbour, looked up by key in the rebuild's `filmes_na_vizinhanca`
 * (`vizinhos` has no index on `vizinho_id`). */
export const noNeighbourRowSql = (...films: ReadonlyArray<string>): string =>
  `NOT EXISTS (SELECT 1 FROM filmes_na_vizinhanca m WHERE m.filme_id IN (${films.join(', ')}))`

// A signal [sinal]: one way a Fato becomes Evidence in the recommendation (`recomendacao/sinais/`). A Pessoa signal
// speaks of one Presente; a film signal (Clima, group or alone, IMDb rating) speaks of no one and only adds a bonus
// to the order. Both return Evidence on the round's Candidates only.

/** What the signals get (Python's `Rodada`). */
export interface Round {
  readonly db: Connection
  readonly weights: Weights
  /** `YYYY-MM-DD`, the request's. */
  readonly today: string
  /** Left after the Vetos and the Restrições, in id order. */
  readonly candidates: ReadonlyMap<string, Candidate>
  /** The Candidates are the few titles of a screen (#3963): a signal starts
   * from their rows instead of walking what the entities have in the whole
   * Catálogo, for the same Evidence. */
  readonly few?: boolean
  readonly attendees: ReadonlyArray<string>
  /** The Climas asked for, in the order asked. */
  readonly moods: ReadonlyArray<Mood>
  /** Each slider of the Painel and the number of its step (#481), the
   * default one when the request left it out. */
  readonly panel: ReadonlyMap<SliderName, number>
  readonly refillMoods?: {
    readonly moods: ReadonlyArray<Mood>
    readonly kept: (filmId: string) => boolean
  }
  /** The tags asked for (`tags`, #587), in the order asked. */
  readonly tags: ReadonlyArray<Tag>
  /** Each Presente's Escala, read once for the round: every signal reads
   * her Notas on the same scale. */
  readonly scales: ReadonlyMap<string, RatingScale>
  /** The Lista da Casa of the Session's Casa (#502): film → the name of
   * who put it there. */
  readonly householdList?: ReadonlyMap<string, string>
  /** The request speaks of the year (a year Restrição; the Novo ↔
   * Clássico slider of map #455 too): the Época do grupo stays off. */
  readonly yearAsked?: boolean
  /** The Session being redone, which the Trocado recente leaves out. */
  readonly session?: string
  /** Each Presente's elo weights off the default (#1300), by slug: they
   * weigh only her own Evidências. A Presente without an entry, or an elo
   * she left at the default, takes `[path.weight]`. */
  readonly linkWeights?: ReadonlyMap<string, Readonly<Record<string, number>>>
  /** A Wikidata genre's label as an Evidência line says it (#1034,
   * #1058): null when it has no Portuguese words, and the line is left
   * out. Without it, the label as it is. */
  readonly genreLabel?: GenreLabel
  /** A TMDB keyword's label (#1404), or undefined: a keyword with none is
   * never named in a line. Without it, no keyword is named. */
  readonly keywordLabel?: (keyword: string) => string | undefined
}

/** One Pessoa's elo at a weight she has not saved: the preview of an elo
 * weight (#544, #1300). */
export interface LinkWeightOverride {
  readonly person: string
  readonly link: Link
  readonly weight: number
}

/** The Escala of a Presente of the round. */
export const scaleOf = (
  round: Pick<Round, 'scales'>,
  person: string,
): RatingScale => {
  const scale = round.scales.get(person)
  if (scale === undefined) throw pythonError('KeyError', `'${person}'`)
  return scale
}

export type SignalEffect = Effect.Effect<
  ReadonlyArray<Evidence>,
  EngineError | SqliteError,
  Environment | DataStore
>

export interface Signal {
  /** Python's module name: the signals run in its alphabetical order, and
   * that order is the order of the Evidence (R8). */
  readonly module: string
  /** Evidence about one Presente. */
  readonly forPerson?: (round: Round, person: string) => SignalEffect
  /** Film lines, about no one (`person` null). */
  readonly forFilm?: (round: Round) => SignalEffect
  /** Whether the film lines are a request bonus, what the request asked
   * for: the Pedido ↔ Gosto slider multiplies them (#490). */
  readonly requested?: boolean
  /** Whether the film lines are a bonus for the film's acclaim: the
   * Aclamado ↔ Tanto faz slider multiplies them (#1007). */
  readonly acclaim?: boolean
}

const candidateLists = new WeakMap<ReadonlyMap<string, Candidate>, string>()

/** The round's Candidate ids as a JSON list, for
 * `filme_id IN (SELECT value FROM json_each(?))`: a signal asks SQL for
 * the Candidates' rows only instead of handing the whole catalog to JS.
 * Built once per round. */
export const candidatesJson = (round: Round): string => {
  const cached = candidateLists.get(round.candidates)
  if (cached !== undefined) return cached
  const list = JSON.stringify([...round.candidates.keys()])
  candidateLists.set(round.candidates, list)
  return list
}

// The tag vocabulary (#587): every tag or subgenre a request may name with `tags` or `onlyTags`. A Tag is one name
// over five sources, joined by the search key of the name (`searchKey`: no case, no accent, any run of punctuation
// one space): the Tag Genome's tags, the MovieLens tags some film has from `MOVIELENS_TAG_MIN_USERS` users, the
// TMDB keywords of the Candidatos (#1404), the Wikidata genres (P136, the `genero` edges) and the IMDb genres.
// "feel-good" and "feel good" are one Tag. Its pt-BR label comes from `config/tag_labels.toml` (#560) when the file
// has one; a tag the file hides is left out, and so is a TMDB keyword with no label.

/** Where a Tag was found. */
export type TagSource =
  | 'anilist'
  | 'genome'
  | 'movielens'
  | 'tmdb'
  | 'wikidata'
  | 'imdb'

export interface Tag {
  /** The name as a source has it: the Tag Genome's, else MovieLens's, the
   * TMDB's, the IMDb's or the Wikidata label. */
  readonly name: string
  /** The pt-BR label of `config/tag_labels.toml`, or null. */
  readonly label: string | null
  /** The tag as each source stores it. */
  readonly genome: ReadonlyArray<string>
  readonly movielens: ReadonlyArray<string>
  /** TMDB keywords (`palavras_chave_tmdb`), in English. */
  readonly tmdb: ReadonlyArray<string>
  /** Wikidata genre QIDs. */
  readonly genres: ReadonlyArray<string>
  readonly imdbGenres: ReadonlyArray<string>
}

/** A Tag as the search gives it. */
export interface TagMatch {
  /** Present when the name is only usable in this browse filter. */
  readonly filter?: 'animeTags'
  readonly name: string
  readonly label: string | null
  readonly sources: ReadonlyArray<TagSource>
}

export interface TagSearch {
  readonly query: string
  readonly tags: ReadonlyArray<TagMatch>
}

export interface TagSearchRequest {
  readonly recommendation?: boolean
  readonly query: string
  /** At most this many; `TAG_SEARCH_LIMIT` when absent. */
  readonly limit?: number
}

export const TAG_SEARCH_LIMIT = 20
export const TAG_SEARCH_LIMIT_MAX = 100
const TAG_SEARCH_MIN_LENGTH = 2

const TagLabels = Schema.Record(
  Schema.String,
  Schema.Struct({
    label: Schema.optionalKey(Schema.String),
    hidden: Schema.optionalKey(Schema.Boolean),
  }),
)

/** The labels of `tag_labels.toml` by the tag's search key, and the keys
 * it hides; both empty without the file. */
const readLabels = Effect.gen(function* () {
  const env = yield* Environment
  const labels = new Map<string, string>()
  const hidden = new Set<string>()
  if (!existsSync(join(env.config, 'tag_labels.toml')))
    return { labels, hidden }
  for (const [tag, entry] of Object.entries(
    yield* env.readConfig('tag_labels', TagLabels),
  )) {
    if (entry.hidden === true) hidden.add(searchKey(tag))
    else if (entry.label !== undefined) labels.set(searchKey(tag), entry.label)
  }
  return { labels, hidden }
})

interface Building {
  name: string
  readonly genome: string[]
  readonly movielens: string[]
  readonly tmdb: string[]
  readonly genres: string[]
  readonly imdbGenres: string[]
}

type Field = 'genome' | 'movielens' | 'tmdb' | 'genres' | 'imdbGenres'

/** Every Tag, in name order, read from the Catálogo once per database
 * file (`Connection.memo`, #888): a search reads it on every keystroke. */
const vocabulary = (
  db: Connection,
): Effect.Effect<ReadonlyArray<Tag>, EngineError | SqliteError, Environment> =>
  db.memo('tag-vocabulary', readVocabulary(db))

const readVocabulary = (
  db: Connection,
): Effect.Effect<ReadonlyArray<Tag>, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { labels, hidden } = yield* readLabels
    const byKey = new Map<string, Building>()
    const add = (name: string, field: Field, value: string) => {
      const key = searchKey(name)
      if (key === '' || hidden.has(key)) return
      // A TMDB keyword never shows without a label (#1404).
      if (field === 'tmdb' && !labels.has(key)) return
      const tag = byKey.get(key) ?? {
        name,
        genome: [],
        movielens: [],
        tmdb: [],
        genres: [],
        imdbGenres: [],
      }
      if (!tag[field].includes(value)) tag[field].push(value)
      byKey.set(key, tag)
    }
    for (const row of yield* db.all(
      "SELECT tag FROM tags_no_catalogo WHERE fonte = 'genoma' ORDER BY tag",
    ))
      add(text(row, 'tag'), 'genome', text(row, 'tag'))
    for (const row of yield* db.all(
      'SELECT tag FROM tags_movielens GROUP BY tag HAVING max(usuarios) >= ? ORDER BY tag',
      MOVIELENS_TAG_MIN_USERS,
    ))
      add(text(row, 'tag'), 'movielens', text(row, 'tag'))
    for (const row of yield* db.all(
      'SELECT DISTINCT palavra FROM palavras_chave_tmdb ORDER BY palavra',
    ))
      add(text(row, 'palavra'), 'tmdb', text(row, 'palavra'))
    for (const row of yield* db.all(
      'SELECT DISTINCT genero FROM generos_imdb ORDER BY genero',
    ))
      add(text(row, 'genero'), 'imdbGenres', text(row, 'genero'))
    for (const row of yield* db.all(
      `SELECT DISTINCT e.id, e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
         WHERE a.predicado = 'genero' ORDER BY e.rotulo, e.id`,
    ))
      add(text(row, 'rotulo'), 'genres', text(row, 'id'))
    return [...byKey]
      .map(([key, tag]) => ({ ...tag, label: labels.get(key) ?? null }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  })

const sourcesOf = (tag: Tag): ReadonlyArray<TagSource> => [
  ...(tag.genome.length > 0 ? (['genome'] as const) : []),
  ...(tag.movielens.length > 0 ? (['movielens'] as const) : []),
  ...(tag.tmdb.length > 0 ? (['tmdb'] as const) : []),
  ...(tag.genres.length > 0 ? (['wikidata'] as const) : []),
  ...(tag.imdbGenres.length > 0 ? (['imdb'] as const) : []),
]

/** How well a Tag's name or label answers the query: 0 the whole name, 1
 * its start, 2 any word's start, 3 anywhere; undefined, not at all. */
const rankOf = (
  tag: Pick<Tag, 'name' | 'label'>,
  query: string,
): number | undefined => {
  const ranks = [tag.name, ...(tag.label === null ? [] : [tag.label])].map(
    (name): number | undefined => {
      const key = searchKey(name)
      if (key === query) return 0
      if (key.startsWith(query)) return 1
      if (` ${key}`.includes(` ${query}`)) return 2
      return key.includes(query) ? 3 : undefined
    },
  )
  const found = ranks.filter((r): r is number => r !== undefined)
  return found.length > 0 ? Math.min(...found) : undefined
}

/** The Tags whose English name or pt-BR label has the search key: the whole
 * name first, then its start. */
export const tagsNamed = (db: Connection, key: string) =>
  Effect.map(vocabulary(db), (tags) =>
    tags
      .flatMap((tag) => {
        const rank = rankOf(tag, key)
        return rank === undefined ? [] : [{ tag, rank }]
      })
      .sort((a, b) => a.rank - b.rank)
      .map(({ tag }) => tag),
  )

export const tagMatch = (tag: Tag): TagMatch => ({
  name: tag.name,
  label: tag.label,
  sources: sourcesOf(tag),
})

/** `searchTags`: the Tags whose English name or pt-BR label has the query,
 * accent- and case-insensitive; the whole name first, then its start. */
export const searchTags = (request: TagSearchRequest) =>
  Effect.gen(function* () {
    const query = pyStrip(request.query)
    const key = searchKey(query)
    if (key.length < TAG_SEARCH_MIN_LENGTH)
      return yield* engineError(
        'invalid_usage',
        `a busca de tags precisa de pelo menos ${TAG_SEARCH_MIN_LENGTH} letras ou números`,
      )
    const limit = request.limit ?? TAG_SEARCH_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > TAG_SEARCH_LIMIT_MAX)
      return yield* engineError(
        'invalid_usage',
        `o limite da busca de tags vai de 1 a ${TAG_SEARCH_LIMIT_MAX}`,
      )
    const found = yield* (yield* Sqlite).read((db) => tagsNamed(db, key))
    const extra = request.recommendation ? [] : yield* aniListTags
    if (!extra.length)
      return { query, tags: found.slice(0, limit).map(tagMatch) }
    const matches = new Map(
      found.map((tag) => [searchKey(tag.name), tagMatch(tag)]),
    )
    for (const tag of extra) {
      if (rankOf(tag, key) === undefined) continue
      const name = searchKey(tag.name)
      const known = matches.get(name)
      if (!known)
        matches.set(name, { ...tag, sources: ['anilist'], filter: 'animeTags' })
      else if (!known.sources.includes('anilist'))
        matches.set(name, { ...known, sources: [...known.sources, 'anilist'] })
    }
    const tags = [...matches.values()]
      .map((tag) => ({ tag, rank: rankOf(tag, key)! }))
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          (a.tag.name < b.tag.name ? -1 : a.tag.name > b.tag.name ? 1 : 0),
      )
      .slice(0, limit)
      .map(({ tag }) => tag)
    return { query, tags } satisfies TagSearch
  })

/** The Tags asked for, by English name or pt-BR label, each once in the
 * order asked, and a warning for each name outside the vocabulary: as a
 * Clima's, a tag only pulls the order, so it is not an error. */
export const resolveTags = (
  db: Connection,
  asked: ReadonlyArray<string>,
): Effect.Effect<
  { readonly tags: ReadonlyArray<Tag>; readonly warnings: string[] },
  EngineError | SqliteError,
  Environment
> =>
  Effect.gen(function* () {
    if (asked.length === 0) return { tags: [], warnings: [] }
    const byKey = new Map<string, Tag>()
    for (const tag of yield* vocabulary(db)) {
      byKey.set(searchKey(tag.name), tag)
      if (tag.label !== null && !byKey.has(searchKey(tag.label)))
        byKey.set(searchKey(tag.label), tag)
    }
    const tags: Tag[] = []
    const warnings: string[] = []
    for (const name of asked) {
      const tag = byKey.get(searchKey(name))
      if (tag === undefined)
        warnings.push(
          `a tag '${pyStrip(name)}' não está no vocabulário e ficou de fora.`,
        )
      else if (!tags.includes(tag)) tags.push(tag)
    }
    return { tags, warnings }
  })

/** How a Tag reads to the Dono: the pt-BR label, else the name. */
export const tagText = (tag: Pick<Tag, 'name' | 'label'>): string =>
  tag.label ?? tag.name

/** Every name and pt-BR label of the vocabulary as the Leitura do pedido
 * matches it (its words' search keys), with the Tag's name. */
export const tagPhrases = (
  db: Connection,
): Effect.Effect<
  Array<readonly [ReadonlyArray<string>, string]>,
  EngineError | SqliteError,
  Environment
> =>
  Effect.map(vocabulary(db), (tags) =>
    tags.flatMap((tag) =>
      [tag.name, ...(tag.label === null ? [] : [tag.label])].map(
        (name) => [searchKey(name).split(' '), tag.name] as const,
      ),
    ),
  )

// A film line from MovieLens tags, the Tag Genome or a genre (`recomendacao/sinais/_tags.py`). The Clima and the
// group-or-alone signals share it: for a set of tags (and, for a Clima, genres), each Candidate gets at most one
// Evidence, the strongest it finds. A film with five tags of the same Clima does not get five bonuses. On equal
// strength, tags.csv before the genome, the genome before the genre, then the larger count or relevance. The Clima
// also reads the Tags do modelo (#390): a pull with no line, below any line of the same strength. For the Clima, a
// tag backs the film only if it is one of the film's own (#439): among its `[mood] genome_own_tags` by relevance
// above the tag's mean, or its `movielens_own_tags` by users (`posicoes_das_tags`, from the rebuild). A Clima with
// `tag_genres` (#530) takes a tag only from a film with one of those IMDb genres, or with none loaded; its genre
// line is not gated. The Clima and the tags asked for also read the TMDB keywords (#1404), by the search key of the
// name: on a film with no genome, a keyword is one of its own tags, always weak (`tmdbKeywordStrength`).

const marks = (values: ReadonlyArray<unknown>): string =>
  values.map(() => '?').join(',')

/** A query over the tag (or genre) rows of the Candidates. */
interface TagQuery {
  readonly round: Round
  readonly label: string
  readonly weight: number
  /** The Candidates' ids, as `candidatesJson`. */
  readonly candidates: string
  readonly consider: (evidence: Evidence, tieBreak: PyOrderable[]) => void
  /** For the Clima: how far among the film's own tags a tag may be, and
   * the IMDb genres its tags need. */
  readonly own?: MoodTags
}

/** How far among a film's own tags a tag may be to back a Clima (#439),
 * and the IMDb genres the film needs for it (#530; empty, none). */
interface MoodTags {
  readonly genome: number
  readonly movielens: number
  readonly genres: ReadonlyArray<string>
}

/** The SQL that keeps a row of `alias` only within the film's first
 * `limit` own tags of `source`; empty without a limit. */
const ownTagFilter = (
  alias: string,
  source: 'genoma' | 'tags_movielens',
  limit: number | undefined,
) =>
  limit === undefined
    ? ''
    : ` AND EXISTS (SELECT 1 FROM posicoes_das_tags p WHERE p.fonte = '${source}' AND p.filme_id = ${alias}.filme_id AND p.tag = ${alias}.tag AND p.posicao <= ${limit})`

/** The SQL that keeps a row of `alias` only for a film with one of the
 * Clima's tag genres, or with no IMDb genre; empty without them. Its
 * parameters are `genres`, after the query's own. */
const genreGate = (alias: string, genres: ReadonlyArray<string> = []) =>
  genres.length === 0
    ? ''
    : ` AND (NOT EXISTS (SELECT 1 FROM generos_imdb gi WHERE gi.filme_id = ${alias}.filme_id) OR EXISTS (SELECT 1 FROM generos_imdb gi WHERE gi.filme_id = ${alias}.filme_id AND gi.genero IN (${marks(genres)})))`

/** A film line of a tag (or genre) row, with its Fact's source, date and
 * id. */
const tagLine = (
  query: TagQuery,
  row: Row,
  line: Pick<Evidence, 'strength' | 'kind' | 'text'> &
    Partial<Pick<Evidence, 'shown'>>,
): Evidence =>
  makeEvidence({
    person: null,
    filmId: text(row, 'filme_id'),
    ...line,
    source: text(row, 'fonte'),
    date: text(row, 'data'),
    factId: text(row, 'fato_id'),
    base: query.weight,
  })

const movielensTags = (query: TagQuery, tags: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    for (const row of yield* query.round.db.all(
      `SELECT * FROM tags_movielens t WHERE tag IN (${marks(tags)}) AND usuarios >= ? AND +filme_id IN (SELECT value FROM json_each(?))${ownTagFilter('t', 'tags_movielens', query.own?.movielens)}${genreGate('t', query.own?.genres)} ORDER BY filme_id, tag`,
      ...tags,
      MOVIELENS_TAG_MIN_USERS,
      query.candidates,
      ...(query.own?.genres ?? []),
    )) {
      const users = num(row, 'usuarios')
      const strength = movielensTagStrength(users)
      if (strength)
        query.consider(
          tagLine(query, row, {
            strength,
            kind: 'review',
            text: `${query.label}: ${integerText(users)} usuários do MovieLens marcaram o filme com a tag "${text(row, 'tag')}"`,
          }),
          [2, users, text(row, 'tag')],
        )
    }
  })

const genomeTags = (query: TagQuery, tags: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    for (const row of yield* query.round.db.all(
      `SELECT * FROM genoma g WHERE tag IN (${marks(tags)}) AND relevancia >= ? AND +filme_id IN (SELECT value FROM json_each(?))${ownTagFilter('g', 'genoma', query.own?.genome)}${genreGate('g', query.own?.genres)} ORDER BY filme_id, tag`,
      ...tags,
      GENOME_MIN_RELEVANCE,
      query.candidates,
      ...(query.own?.genres ?? []),
    )) {
      const relevance = num(row, 'relevancia')
      const strength = genomeStrength(relevance)
      if (strength)
        query.consider(
          tagLine(query, row, {
            strength,
            kind: 'review',
            // Two places cut, not rounded: 0.799 reads "0,79", below the
            // 0.80 threshold of the ruler, as the line's strength.
            text: `${query.label}: relevância ${truncate2(relevance)} da tag "${text(row, 'tag')}" para o filme no Tag Genome`,
          }),
          [1, relevance, text(row, 'tag')],
        )
    }
  })

/** A TMDB keyword whose search key is a tag's backs a film with no genome
 * (#1404): weak, with the keyword's Fato. On equal strength it wins over a
 * genre line, which is broader, and loses to a MovieLens or genome line. */
const tmdbKeywords = (query: TagQuery, tags: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const keys = [...new Set(tags.map(searchKey))]
    for (const row of yield* query.round.db.all(
      `SELECT k.* FROM palavras_chave_tmdb k JOIN palavras_tmdb_no_catalogo c ON c.palavra = k.palavra
         WHERE c.chave IN (${marks(keys)}) AND +k.filme_id IN (SELECT value FROM json_each(?))
           AND ${noGenomeSql('k.filme_id')}${genreGate('k', query.own?.genres)}
         ORDER BY k.filme_id, k.palavra`,
      ...keys,
      query.candidates,
      ...(query.own?.genres ?? []),
    ))
      query.consider(
        tagLine(query, row, {
          strength: tmdbKeywordStrength(),
          kind: 'review',
          text: tmdbKeywordText(
            query.label,
            query.round.keywordLabel?.(text(row, 'palavra')),
          ),
        }),
        [0.5, 0, text(row, 'palavra')],
      )
  })

/** A Tag do modelo (#390) from `[model_tags] min_confidence` pulls as a
 * genome `as_relevance` would, with no line and no Fato; on equal
 * strength, any line wins over it. Only films with no genome have one. */
const modelTags = (query: TagQuery, tags: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const { min_confidence: minimum, as_relevance: relevance } =
      query.round.weights.model_tags
    const strength = genomeStrength(relevance)
    if (strength === null) return
    for (const row of yield* query.round.db.all(
      `SELECT filme_id, tag, confianca FROM tags_do_modelo m WHERE tag IN (${marks(tags)}) AND confianca >= ? AND +filme_id IN (SELECT value FROM json_each(?))${genreGate('m', query.own?.genres)} ORDER BY filme_id, tag`,
      ...tags,
      minimum,
      query.candidates,
      ...(query.own?.genres ?? []),
    ))
      query.consider(
        makeEvidence({
          person: null,
          filmId: text(row, 'filme_id'),
          strength,
          kind: 'review',
          text: `${query.label}: tag "${text(row, 'tag')}" do modelo`,
          source: null,
          date: null,
          factId: null,
          base: query.weight,
          countsAsFact: false,
          shown: false,
        }),
        [-1, num(row, 'confianca'), text(row, 'tag')],
      )
  })

const genreLines = (query: TagQuery, genres: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    for (const row of yield* query.round.db.all(
      `SELECT a.filme_id, a.fato_id, a.fonte, a.data, e.rotulo,
              ${portugueseLabelSql('e')} AS rotulo_pt FROM arestas a
         JOIN entidades e ON e.id = a.entidade_id
         WHERE a.predicado = 'genero' AND a.entidade_id IN (${marks(genres)})
           AND +a.filme_id IN (SELECT value FROM json_each(?))
         ORDER BY a.filme_id, e.rotulo`,
      ...genres,
      query.candidates,
    )) {
      const label = (query.round.genreLabel ?? labelAsIs)(
        text(row, 'rotulo'),
        num(row, 'rotulo_pt') === 1,
      )
      query.consider(
        tagLine(query, row, {
          strength: moodGenreStrength(),
          kind: 'metadata',
          text: `${query.label}: do gênero ${label ?? text(row, 'rotulo')}`,
          // A genre with no Portuguese words still pulls, with no line.
          ...(label === null && { shown: false }),
        }),
        [0, 0, text(row, 'rotulo')],
      )
    }
  })

/** Candidate → the strongest Evidence among the given tags and genres. */
export const strongest = (
  round: Round,
  label: string,
  tags: ReadonlyArray<string>,
  genres: ReadonlyArray<string> = [],
  weight = 1.0,
  /** The Clima's: the Tags do modelo, the TMDB keywords (#1404), the
   * film's own tags (#439) and its tag genres (#530). */
  mood?: MoodTags,
): Effect.Effect<ReadonlyArray<Evidence>, SqliteError> =>
  Effect.gen(function* () {
    // Each query asks SQL for the Candidates' rows only, and only for the
    // tags strong enough to give Evidence: the rest never reach JS. The
    // `+` keeps SQLite on the tag (or genre) index, with the Candidates as
    // a membership test; driving from the Candidates is slower here.
    const found = new Map<string, readonly [PyOrderable[], Evidence]>()
    const query: TagQuery = {
      round,
      label,
      weight,
      candidates: candidatesJson(round),
      ...(mood !== undefined && { own: mood }),
      consider: (evidence, tieBreak) => {
        const key = [STRENGTHS.indexOf(evidence.strength), ...tieBreak]
        const current = found.get(evidence.filmId)
        if (current === undefined || compareTuple(key, current[0]) > 0)
          found.set(evidence.filmId, [key, evidence])
      },
    }
    yield* movielensTags(query, tags)
    yield* genomeTags(query, tags)
    if (genres.length > 0) yield* genreLines(query, genres)
    if (mood !== undefined) yield* tmdbKeywords(query, tags)
    if (mood !== undefined) yield* modelTags(query, tags)
    return [...found.values()].map(([, evidence]) => evidence)
  })

// The tag bonus (#587): a film line for each tag asked for (`tags`) that backs the film, by the rules of a Clima
// tag (`mood.ts`, `tags.ts`): one of the film's own tags in the Tag Genome (`[mood] genome_own_tags`) or among
// MovieLens's (`movielens_own_tags`), a Wikidata genre edge, a Tag do modelo from `min_confidence` or a TMDB
// keyword (#1404) on a film with no genome, or, after them, an IMDb genre. The weight is `[mood] weight`, per tag.
// The line says "tag: enemies to lovers" and is never a Fato. Born after the port: no Python name, so it goes at
// the end of the signals.

/** The films with one of the Tag's IMDb genres, by id. */
const imdbGenreFilms = (round: Round, tag: Tag) =>
  tag.imdbGenres.length === 0
    ? Effect.succeed([] as string[])
    : Effect.map(
        round.db.all(
          `SELECT DISTINCT filme_id FROM generos_imdb WHERE genero IN (${marks(tag.imdbGenres)}) AND +filme_id IN (SELECT value FROM json_each(?)) ORDER BY filme_id`,
          ...tag.imdbGenres,
          candidatesJson(round),
        ),
        (rows) => rows.map((row) => text(row, 'filme_id')),
      )

const linesOf = (round: Round, tag: Tag) =>
  Effect.gen(function* () {
    const { mood } = round.weights
    const label = `tag: ${tagText(tag)}`
    const found = yield* strongest(
      round,
      label,
      [...new Set([...tag.genome, ...tag.movielens, ...tag.tmdb])],
      tag.genres,
      mood.weight,
      {
        genome: mood.genome_own_tags,
        movielens: mood.movielens_own_tags,
        genres: [],
      },
    )
    const lines: Evidence[] = found.map((e) => ({
      ...e,
      text: label,
      countsAsFact: false,
    }))
    const backed = new Set(lines.map((e) => e.filmId))
    for (const filmId of yield* imdbGenreFilms(round, tag)) {
      if (backed.has(filmId)) continue
      lines.push(
        makeEvidence({
          person: null,
          filmId,
          text: label,
          source: 'IMDb',
          date: round.candidates.get(filmId)?.imdbDate ?? null,
          strength: moodGenreStrength(),
          kind: 'metadata',
          factId: null,
          base: mood.weight,
          countsAsFact: false,
        }),
      )
    }
    return lines
  })

export const tag: Signal = {
  module: 'tag',
  requested: true,
  forFilm: (round) =>
    Effect.map(
      Effect.forEach(round.tags, (t) => linesOf(round, t)),
      (lines) => lines.flat(),
    ),
}

// A Clima's film lines, by its tags and genres or, for a Clima of popularity, by the IMDb votes (#387). Shared by
// the Clima signal (`mood.ts`) and the Painel's sliders that pull a Clima (`panel/`).

/** The Clima's lines, each with the `[mood]` (or `[popularity]`) bonus. */
export const moodLines = (
  round: Round,
  m: Mood,
): Effect.Effect<ReadonlyArray<Evidence>, SqliteError> =>
  Effect.suspend(() => {
    const ofRound = moodsRead.get(round) ?? new Map()
    moodsRead.set(round, ofRound)
    const read = ofRound.get(m)
    if (read !== undefined) return Effect.succeed(read)
    return Effect.tap(readMoodLines(round, m), (lines) =>
      Effect.sync(() => ofRound.set(m, lines)),
    )
  })

/** The lines of each Clima already read in a round: the signal and
 * `moodSupport` ask for the same ones (#4543). */
const moodsRead = new WeakMap<Round, Map<Mood, ReadonlyArray<Evidence>>>()

const readMoodLines = (round: Round, m: Mood) => {
  const { popularity } = m
  return popularity === null
    ? strongest(
        round,
        `Clima ${m.name}`,
        m.tags,
        m.genres,
        round.weights.mood.weight,
        {
          genome: round.weights.mood.genome_own_tags,
          movielens: round.weights.mood.movielens_own_tags,
          genres: m.tagGenres,
        },
      )
    : Effect.sync(() => popularityLines(round, m.name, popularity))
}

// The pull of a Clima of popularity, conhecido or desconhecido (#387): a film line from the film's IMDb votes, with
// no tags or genres. The votes sit on a log scale between `[popularity] votes_low` and `votes_high` (#386);
// conhecido pulls the films above its middle (31,623 votes with 1,000 and 1,000,000), desconhecido those below, and
// a film at the middle gets no line. The scale is fixed, not a percentile over the Round's Candidates: those
// already passed the Vetos and Restrições, and the pull would change with an unrelated "nada de terror".

/** The `fato_id` prefix of the line. */
const POPULARITY_TABLE = 'popularidade'

/** How far the film answers the Clima, from 0 to 1. */
const pull = (
  popularity: Popularity,
  votes: number,
  { votes_low: low, votes_high: high }: Round['weights']['popularity'],
): number => {
  const scale =
    (Math.log10(votes) - Math.log10(low)) / (Math.log10(high) - Math.log10(low))
  const position = Math.min(1, Math.max(0, scale))
  return Math.max(
    0,
    popularity === 'known' ? 2 * position - 1 : 1 - 2 * position,
  )
}

/** The Clima's line for each Candidate that answers it. */
const popularityLines = (
  round: Round,
  name: string,
  popularity: Popularity,
): Evidence[] => {
  const weights = round.weights.popularity
  const out: Evidence[] = []
  for (const [filmId, film] of round.candidates) {
    const share = pull(popularity, film.votes, weights)
    if (share <= 0 || weights.weight === 0) continue
    out.push(
      makeEvidence({
        person: null,
        filmId,
        text: `Clima ${name}: ${integerText(film.votes)} votos no IMDb`,
        source: 'IMDb',
        date: film.imdbVotesDate,
        strength: popularityStrength(),
        kind: 'metadata',
        factId: factId(POPULARITY_TABLE, filmId, popularity, pyInt(film.votes)),
        base: weights.weight * share,
        countsAsFact: false,
      }),
    )
  }
  return out
}

// Conhecido ↔ Desconhecido (#481): the `[popularity]` bonus of the Climas conhecido and desconhecido (#387), times
// the step's number. A positive number pulls the known films (the conhecido's line), a negative one the unknown
// (the desconhecido's), and 0 adds nothing. The two Climas are the steps 2 and 4: asked as a Clima, the line is the
// same. When the Clima of the same end is asked too, the larger bonus counts, not the sum: the Clima's line gives
// way to the slider's (`pulls`, `signals/mood.ts`).

/** The end the slider's number pulls to, if any. */
const popularityEnd = (value: number): Popularity | null =>
  value > 0 ? 'known' : value < 0 ? 'unknown' : null

const popularity: Slider<'popularity'> = {
  name: 'popularity',
  pulls: (value, mood) =>
    mood.popularity !== null && mood.popularity === popularityEnd(value),
  forFilm: (round: Round, value: number) =>
    Effect.gen(function* () {
      const end = popularityEnd(value)
      if (end === null) return []
      const mood = (yield* readMoods).find((m) => m.popularity === end)
      return popularityLines(round, mood?.name ?? end, end).map((line) => ({
        ...line,
        base: line.base * Math.abs(value),
      }))
    }),
}

// Pedido ↔ Gosto (#490): how much what the night asks for weighs against what each Presente likes. The step's
// number multiplies every request bonus, the film lines of the signals marked `requested` (the Climas and the tags
// asked, and the other sliders' lines): ×2 at the Pedido end, ×0.25 at the Gosto end, ×1 at the default. The film's
// own bonuses (IMDb rating, critics, group or alone), the utility, the Vetos and the Restrições do not
// change.

const requestWeight: Slider<'request'> = { name: 'request' }

/** The multiplier on the round's request bonuses. */
export const requestMultiplier = (round: Round): number =>
  round.panel.get(requestWeight.name) ?? 1

// Leve ↔ Pesado (#484): the bonus of the Clima leve or sombrio, times the step's number, as if the Clima were asked
// (`[mood] weight` times the Strength's multiplier, with the same "Clima leve: ..." line). A positive number pulls
// the leve films, a negative one the sombrio, and 0 adds nothing. A nudge only: `only_mood` and `no_mood` stay the
// filters. When the Clima of the same end is asked too, the larger bonus counts, not the sum: the chip's line gives
// way to the slider's (`pulls`).

/** The Clima the slider's number pulls to, if any. */
const toneMood = (value: number): string | null =>
  value > 0 ? 'leve' : value < 0 ? 'sombrio' : null

const tone: Slider<'tone'> = {
  name: 'tone',
  pulls: (value, mood) => mood.name === toneMood(value),
  forFilm: (round: Round, value: number) =>
    Effect.gen(function* () {
      const name = toneMood(value)
      const mood = (yield* readMoods).find((m) => m.name === name)
      if (mood === undefined) return []
      const lines = yield* moodLines(round, mood)
      return lines.map((line) => ({
        ...line,
        base: line.base * Math.abs(value),
      }))
    }),
}

// The sliders of the Painel [panel] (#481), in the order the panel shows them. Each slider has a table in `config/panel.toml`.

export const SLIDERS = [
  popularity,
  tone,
  era,
  requestWeight,
  acclaim,
  fairness,
  discovery,
] as const

/** A slider's name in code, as the request and `panel.toml` say it. */
export type SliderName = (typeof SLIDERS)[number]['name']

// The Regra de escolha [choice rule]: how a Session joins its Presentes' utilities to order the films
// (`recomendacao/regra.py`).
//
// A Presente with no Fact about the film (utility `null`) counts as neutral, 0.5. A film with no known utility for
// anyone has no key and goes last.
//
// - `default`: the lowest utility, ties broken by the mean.
// - `average`: the plain mean.
// - `by` someone: only that Pessoa's utility. Everyone's Vetos and
//   Restrições still hold, because they remove films before the order.
//
// The Satisfação [satisfaction] only enters the default rule, as `u' = u − factor × (highest − hers)`: the
// adjustment carries that for each Pessoa behind the most satisfied. It does not touch the 0.5 of someone with no
// Fact.

export const RULE_NAMES = ['default', 'average', 'by'] as const
export type RuleName = (typeof RULE_NAMES)[number]

export type Rule =
  | { readonly name: 'default' | 'average' }
  | { readonly name: 'by'; readonly person: string }

/** The utility of someone with no Fact about the film (#37). */
export const NEUTRAL_UTILITY = 0.5

export const DEFAULT_RULE: Rule = { name: 'default' }

/** Only the default rule weighs the satisfaction. */
export const usesSatisfaction = (rule: Rule): boolean => rule.name === 'default'

/** Python's `min`: the first of the smallest. */
const minimum = (values: ReadonlyArray<number>): number =>
  values.reduce((best, value) => (value < best ? value : best))

/** The rule's key for one film, larger is better; `null` when nobody has a
 * known utility. `utilities` is by Presente, in the request's order. */
export const ruleKey = (
  rule: Rule,
  utilities: ReadonlyMap<string, number | null>,
  adjustment?: ReadonlyMap<string, number>,
): readonly number[] | null => {
  if ([...utilities.values()].every((u) => u === null)) return null
  let counted: ReadonlyArray<readonly [string, number | null]> = [...utilities]
  if (rule.name === 'by') {
    const utility = utilities.get(rule.person)
    if (utility === undefined) {
      throw pythonError('KeyError', `'${rule.person}'`)
    }
    counted = [[rule.person, utility]]
  }
  const behind: ReadonlyMap<string, number> =
    usesSatisfaction(rule) && adjustment ? adjustment : new Map()
  const values = counted.map(([person, u]) =>
    u === null ? NEUTRAL_UTILITY : u - (behind.get(person) ?? 0),
  )
  const mean = pySum(values) / values.length
  return rule.name === 'default' ? [minimum(values), mean] : [mean]
}

/** The rule as the result prints it. */
export const ruleToJson = (
  rule: Rule,
): { readonly name: RuleName; readonly person?: string } =>
  rule.name === 'by' && rule.person
    ? { name: rule.name, person: rule.person }
    : { name: rule.name }

// What the Climas asked for back (#937, map #919): the Candidates that some Clima of the request, or of the Cartaz
// comments for the open places, backs by its tags, its genres or a Tag do modelo, the same lines the Clima signal
// gives (`signals/mood-lines.ts`). A Clima of popularity backs no film here: it pulls by the votes, and every film
// has votes.
//
// The order puts the films some asked Clima backs before the ones none backs (`recommend.ts`), so a Clima steers
// the top and the refills, and a nominated film none backs carries "não é leve" (`nomination.ts`).

export interface MoodSupport {
  /** The request's Climas with tags or genres, in the order asked. */
  readonly moods: ReadonlyArray<Mood>
  /** The Candidates some of them, or a refill Clima, backs. */
  readonly backed: ReadonlySet<string>
}

/** The Climas' backing, or null when the request asks for no Clima with
 * tags or genres. */
export const moodSupport = (
  round: Round,
): Effect.Effect<MoodSupport | null, SqliteError> =>
  Effect.gen(function* () {
    const moods = round.moods.filter((m) => m.popularity === null)
    const refill = (round.refillMoods?.moods ?? []).filter(
      (m) => m.popularity === null && !moods.includes(m),
    )
    if (moods.length === 0 && refill.length === 0) return null
    const backed = new Set<string>()
    for (const m of [...moods, ...refill])
      for (const line of yield* moodLines(round, m)) backed.add(line.filmId)
    return { moods, backed }
  })

/** "leve", "leve nem pra rir": the Climas a film is not, for its line. */
export const notMoods = (moods: ReadonlyArray<Mood>): string =>
  moods.map((m) => m.name).join(' nem ')

// Tags populares [popularTags] (#588): the tags the picker suggests under its field, the ones that back the most
// Candidatos. A tag backs a film as it does for `tags` (`signals/tags.ts`): one of the film's own tags in the Tag
// Genome (`[mood] genome_own_tags`, from `GENOME_MIN_RELEVANCE`) or among MovieLens's (`movielens_own_tags`, from
// `MOVIELENS_TAG_MIN_USERS` users). Genres stay out, and so do the Climas' names and tags: the Clima chips already
// offer them (#1097). A tag that names a list or an award (`config/popular_tags.toml`) stays out too: the Galeria's
// shelves offer those. A Tag over both sources counts the larger of the two, not the sum, so a film tagged in both
// counts once.

export interface PopularTag extends Pick<TagMatch, 'name' | 'label'> {
  /** How many Candidatos the tag backs. */
  readonly films: number
}

export interface PopularTagsRequest {
  /** At most this many; `POPULAR_TAGS_LIMIT` when absent. */
  readonly limit?: number
}

export const POPULAR_TAGS_LIMIT = 8
const POPULAR_TAGS_MAX = 50

const PopularTagsToml = Schema.Struct({
  lists: Schema.Array(Schema.String),
})

/** Whether a tag's name or label, by its search key, names a list or an
 * award (`config/popular_tags.toml`). */
export const namesAList = Effect.gen(function* () {
  const { lists } = yield* (yield* Environment).readConfig(
    'popular_tags',
    PopularTagsToml,
  )
  const prefixes = lists.map(searchKey)
  return (key: string): boolean =>
    prefixes.some((list) => key === list || key.startsWith(`${list} `))
})

/** Whether the picker leaves the tag out of the populares: a genre, a
 * Clima's name or tag, or a list or award. */
const leftOut = Effect.gen(function* () {
  const moods = yield* readMoods
  const ofAList = yield* namesAList
  const climas = new Set(
    moods.flatMap((mood) => [mood.name, ...mood.tags]).map(searchKey),
  )
  const named = (key: string) => climas.has(key) || ofAList(key)
  return (tag: Tag): boolean =>
    tag.imdbGenres.length > 0 ||
    tag.genres.length > 0 ||
    named(searchKey(tag.name)) ||
    (tag.label !== null && named(searchKey(tag.label)))
})

/** How many Candidatos each tag backs, by its search key. */
const countsOf = (
  db: Connection,
  weights: Weights,
): Effect.Effect<ReadonlyMap<string, number>, SqliteError> =>
  Effect.gen(function* () {
    const { genome, movielens } = yield* tagFilms(db, weights)
    const candidates = yield* passing(
      db,
      [
        'f.votos >= ?',
        '(f.nota_imdb IS NULL OR f.nota_imdb >= ?)',
        isShownSql('f.id'),
      ],
      [weights.catalog.min_votes, weights.catalog.min_imdb_rating],
    )
    const counts = new Map<string, number>()
    for (const source of [genome, movielens])
      for (const [key, films] of source)
        counts.set(
          key,
          Math.max(counts.get(key) ?? 0, among(films, candidates)),
        )
    return counts
  })

/** Every tag that backs a Candidato, most first; on a tie, by name. Read
 * from the Catálogo once per database file (`Connection.memo`, #888): the
 * count reads millions of rows, and Nova Sessão asks for it on each
 * visit. */
const rankedTags = (
  db: Connection,
  weights: Weights,
): Effect.Effect<
  ReadonlyArray<PopularTag>,
  EngineError | SqliteError,
  Environment
> =>
  db.memo(
    'popular-tags',
    Effect.gen(function* () {
      const counts = yield* countsOf(db, weights)
      const out = yield* leftOut
      const tags = (yield* vocabulary(db)).flatMap((tag) => {
        if (out(tag)) return []
        const films = counts.get(searchKey(tag.name)) ?? 0
        return films > 0 ? [{ name: tag.name, label: tag.label, films }] : []
      })
      tags.sort((a, b) => b.films - a.films)
      return tags
    }),
  )

/** Every Tag Filtros may offer (#3371): with a label, and not one of what
 * the picker leaves out. */
export const offeredTags = (
  db: Connection,
): Effect.Effect<
  ReadonlyArray<Tag & { readonly label: string }>,
  EngineError | SqliteError,
  Environment
> =>
  Effect.gen(function* () {
    const out = yield* leftOut
    return (yield* vocabulary(db)).flatMap((tag) =>
      tag.label === null || out(tag) ? [] : [{ ...tag, label: tag.label }],
    )
  })

/** `popularTags`: the tags that back the most Candidatos, most first; on a
 * tie, by name. A tag `tag_labels.toml` hides is left out. */
const computePopularTags = (
  request: PopularTagsRequest = {},
): Effect.Effect<
  { readonly tags: ReadonlyArray<PopularTag> },
  EngineError | SqliteError,
  Sqlite | Environment
> =>
  Effect.gen(function* () {
    const limit = request.limit ?? POPULAR_TAGS_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > POPULAR_TAGS_MAX)
      return yield* engineError(
        'invalid_usage',
        `o limite das tags populares vai de 1 a ${POPULAR_TAGS_MAX}`,
      )
    const { weights } = yield* Environment
    const tags = yield* (yield* Sqlite).read((db) => rankedTags(db, weights))
    return { tags: tags.slice(0, limit) }
  })

/** `popularTags`, from the cache of results when the data did not change
 * (#890). */
export const popularTags = (request: PopularTagsRequest = {}) =>
  cachedRead(
    'popularTags',
    request,
    { perViewer: false },
    computePopularTags(request),
  )

// A régua [slider] of the Painel [panel] (#481): each entry in `SLIDERS`
// turns the number of its step (from `config/panel.toml`) into a nudge on the order: film lines on the Regra's
// score, or a knob of the ranking. None removes a film, and at the default step each ranks as if it were not there.

interface Slider<Name extends string = string> {
  /** The slider's name in code: its table in `panel.toml`. */
  readonly name: Name
  /** The film lines the slider adds at the number of its step. */
  readonly forFilm?: (round: Round, value: number) => SignalEffect
  /** Whether the slider, at the number of its step, pulls to this Clima:
   * the Clima asked as a chip then adds no line of its own (`mood.ts`). */
  readonly pulls?: (value: number, mood: Mood) => boolean
}
