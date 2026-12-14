import { Effect, Schema } from 'effect'
import { factId, pyFloat } from '../../compat/fact-id.ts'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import {
  awardStrength,
  curatedListStrength,
  imdbRatingStrength,
} from '../../evidence/ruler.ts'
import { Environment } from '../../runtime/Environment.ts'
import type { Signal } from './Signal.ts'
import { ratingText } from '../../evidence/wording.ts'

export const AwardsToml = Schema.Record(
  Schema.String,
  Schema.Struct({ win: Schema.String, nomination: Schema.String }),
)

export const AWARDS_TABLE = 'awards'

export const awards: Signal = {
  module: 'premios',
  acclaim: true,
  forFilm: (round) =>
    Effect.gen(function* () {
      const weights = round.weights.awards
      if (round.candidates.size === 0) return []

      const labels = yield* (yield* Environment).readConfig(
        'awards',
        AwardsToml,
      )
      const rows = yield* round.db.all(
        `SELECT filme_id, entidade_id, predicado, fato_id, fonte, data
           FROM arestas
          WHERE entidade_id IN (SELECT value FROM json_each(?))
            AND predicado IN ('premio', 'indicacao')
          ORDER BY filme_id, predicado DESC, entidade_id, data DESC, fato_id`,
        JSON.stringify(Object.keys(labels)),
      )

      const byFilm = new Map<string, Set<string>>()
      const lines: Evidence[] = []
      for (const row of rows) {
        const filmId = String(row['filme_id'])
        if (!round.candidates.has(filmId)) continue
        const awardId = String(row['entidade_id'])
        const label = labels[awardId]
        if (label === undefined) continue

        // A win comes before a nomination for the same award. The first
        // line carries the whole bonus, regardless of how many awards match.
        const seen = byFilm.get(filmId) ?? new Set<string>()
        if (seen.has(awardId)) continue
        lines.push(
          makeEvidence({
            person: null,
            filmId,
            text: row['predicado'] === 'premio' ? label.win : label.nomination,
            source: String(row['fonte']),
            date: String(row['data']),
            strength: awardStrength(),
            kind: 'metadata',
            factId: factId(AWARDS_TABLE, String(row['fato_id'])),
            base: seen.size === 0 ? weights.weight : 0,
            countsAsFact: false,
          }),
        )
        seen.add(awardId)
        byFilm.set(filmId, seen)
      }
      return lines
    }),
}

// The curated lists (#411): a film in the Criterion Collection (edge
// `colecao`, from Wikidata) or in the main competition of a festival (edge
// `competicao`, from the English Wikipedia) gets one line per list of
// `config/curated_lists.toml`, as the awards (#281). Not a Fato.

export const CuratedListsToml = Schema.Record(
  Schema.String,
  Schema.Struct({
    label: Schema.String,
    top_prize: Schema.optionalKey(Schema.String),
  }),
)

export const CURATED_LISTS_TABLE = 'curated_lists'

export const curatedLists: Signal = {
  module: 'listas_curadas',
  acclaim: true,
  forFilm: (round) =>
    Effect.gen(function* () {
      const weights = round.weights.curated_lists
      if (round.candidates.size === 0) return []

      const lists = yield* (yield* Environment).readConfig(
        'curated_lists',
        CuratedListsToml,
      )
      const candidates = JSON.stringify([...round.candidates.keys()])
      // A film with the festival's top prize, won or nominated, already
      // says it competed there: winning implies competing.
      const prizes = new Set(
        (yield* round.db.all(
          `SELECT filme_id, entidade_id FROM arestas
            WHERE predicado IN ('premio', 'indicacao')
              AND entidade_id IN (SELECT value FROM json_each(?))`,
          JSON.stringify(
            Object.values(lists).flatMap((list) => list.top_prize ?? []),
          ),
        )).map(
          (row) => `${String(row['filme_id'])} ${String(row['entidade_id'])}`,
        ),
      )
      const rows = yield* round.db.all(
        `SELECT filme_id, entidade_id, fato_id, fonte, data
           FROM arestas
          WHERE predicado IN ('colecao', 'competicao')
            AND entidade_id IN (SELECT value FROM json_each(?))
            AND filme_id IN (SELECT value FROM json_each(?))
          ORDER BY filme_id, predicado, entidade_id, data DESC, fato_id`,
        JSON.stringify(Object.keys(lists)),
        candidates,
      )

      const byFilm = new Map<string, Set<string>>()
      const lines: Evidence[] = []
      for (const row of rows) {
        const filmId = String(row['filme_id'])
        const listId = String(row['entidade_id'])
        // The query reads only the lists of the config.
        const list = lists[listId]!
        const seen = byFilm.get(filmId) ?? new Set<string>()
        if (seen.has(listId)) continue
        if (
          list.top_prize !== undefined &&
          prizes.has(`${filmId} ${list.top_prize}`)
        )
          continue
        // The first line carries the whole bonus, however many lists match.
        lines.push(
          makeEvidence({
            person: null,
            filmId,
            text: list.label,
            source: String(row['fonte']),
            date: String(row['data']),
            strength: curatedListStrength(),
            kind: 'metadata',
            factId: factId(CURATED_LISTS_TABLE, String(row['fato_id'])),
            base: seen.size === 0 ? weights.weight : 0,
            countsAsFact: false,
          }),
        )
        seen.add(listId)
        byFilm.set(filmId, seen)
      }
      return lines
    }),
}

// The IMDb rating bonus: a film line for the Candidate rated above the
// minimum (`recomendacao/sinais/nota_imdb.py`).
//
// The bonus is `[imdb_rating] weight × (rating − minimum) / (10 − minimum)`,
// with `[catalog] min_imdb_rating`: a film at the limit gets 0, a 10 the
// whole weight. Like the Clima's, it adds to the Regra's score and never to
// anyone's utility (the Dono's decision of 2026-11-22). The line does not
// count as a Fact: a film with only it is still "só palpites".

/** The `fato_id` prefix of the line, which tells it apart in the output. */
export const IMDB_RATING_TABLE = 'nota_imdb'

export const imdbRating: Signal = {
  module: 'nota_imdb',
  acclaim: true,
  forFilm: (round) =>
    Effect.gen(function* () {
      const weight = round.weights.imdb_rating.weight
      const minimum = round.weights.catalog.min_imdb_rating
      if (!weight || minimum >= 10) return []
      // A film's line reads the Catálogo and the config alone, so it is
      // made once per database file (`Connection.memo`, #1059): with its
      // fact id's hash, it cost every Recomendação a tenth of its time.
      const lines = yield* round.db.memo(
        `imdb-rating:${weight}:${minimum}`,
        Effect.sync(() => new Map<string, Evidence>()),
      )
      const out: Evidence[] = []
      for (const [filmId, film] of round.candidates) {
        const rating = film.imdbRating
        if (rating === null || rating <= minimum) continue
        let line = lines.get(filmId)
        if (line === undefined) {
          line = makeEvidence({
            person: null,
            filmId,
            text: `nota ${ratingText(rating)} no IMDb`,
            source: 'IMDb',
            date: film.imdbDate,
            strength: imdbRatingStrength(),
            kind: 'metadata',
            factId: factId(IMDB_RATING_TABLE, filmId, pyFloat(rating)),
            base: (weight * (rating - minimum)) / (10 - minimum),
            countsAsFact: false,
          })
          lines.set(filmId, line)
        }
        out.push(line)
      }
      return out
    }),
}
