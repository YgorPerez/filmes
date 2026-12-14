// A film line from MovieLens tags, the Tag Genome or a genre
// (`recomendacao/sinais/_tags.py`). The Clima and the group-or-alone
// signals share it: for a set of tags (and, for a Clima, genres), each
// Candidate gets at most one Evidence, the strongest it finds. A film with
// five tags of the same Clima does not get five bonuses. On equal strength,
// tags.csv before the genome, the genome before the genre, then the larger
// count or relevance. The Clima also reads the Tags do modelo (#390): a
// pull with no line, below any line of the same strength. For the Clima, a
// tag backs the film only if it is one of the film's own (#439): among its
// `[mood] genome_own_tags` by relevance above the tag's mean, or its
// `movielens_own_tags` by users (`posicoes_das_tags`, from the rebuild).
// A Clima with `tag_genres` (#530) takes a tag only from a film with one of
// those IMDb genres, or with none loaded; its genre line is not gated.
// The Clima and the tags asked for also read the TMDB keywords (#1404), by
// the search key of the name: on a film with no genome, a keyword is one of
// its own tags, always weak (`tmdbKeywordStrength`).

import { Effect } from 'effect'
import { labelAsIs, portugueseLabelSql } from '../../catalog/genre-label.ts'
import { compareTuple, type PyOrderable } from '../../compat/compare.ts'
import { truncate2 } from '../../compat/number.ts'
import { searchKey } from '../../catalog/search-key.ts'
import { noGenomeSql } from '../data-guards.ts'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import {
  GENOME_MIN_RELEVANCE,
  genomeStrength,
  MOVIELENS_TAG_MIN_USERS,
  moodGenreStrength,
  movielensTagStrength,
  tmdbKeywordStrength,
} from '../../evidence/ruler.ts'
import { STRENGTHS } from '../../evidence/strength.ts'
import { integerText, tmdbKeywordText } from '../../evidence/wording.ts'
import { num, text } from '../../sqlite/row.ts'
import type { Row, SqliteError } from '../../sqlite/Sqlite.ts'
import { candidatesJson, type Round, type Signal } from './Signal.ts'
import { tagText, type Tag } from '../tag-vocabulary.ts'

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
export interface MoodTags {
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

// The tag bonus (#587): a film line for each tag asked for (`tags`) that
// backs the film, by the rules of a Clima tag (`mood.ts`, `tags.ts`): one of
// the film's own tags in the Tag Genome (`[mood] genome_own_tags`) or among
// MovieLens's (`movielens_own_tags`), a Wikidata genre edge, a Tag do modelo
// from `min_confidence` or a TMDB keyword (#1404) on a film with no genome,
// or, after them, an IMDb genre. The weight is `[mood] weight`, per tag. The line says "tag:
// enemies to lovers" and is never a Fato. Born after the port: no Python
// name, so it goes at the end of the signals.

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
