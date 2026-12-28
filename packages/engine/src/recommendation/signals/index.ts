import { Array as Arr, Effect, Schema } from 'effect'
import {
  makeEvidence,
  watchlistStrength,
  householdListStrength,
  SEEN_STRENGTH,
  type Evidence,
  awardStrength,
  type ContentLink,
  imdbRatingStrength,
  neighborStrength,
  seedStrength,
  type SeedKind,
  tasteNeighborsStrength,
  tmdbRecommendationStrength,
  type Strength,
  groupEraStrength,
  groupPickStrength,
  recentSwapStrength,
  contribution,
  castStrength,
  genreStrength,
  HIGH_RATING,
  isHighRating,
  linkStrength,
  pathStrength,
  sharesGenre,
  type RatingScale,
  type PictureOf,
  type RatedLink,
  statedStrength,
} from '../../evidence/ruler.ts'
import {
  type PluralWording,
  ratingText,
  seedDecay,
  belowNeighborhoodCut,
  filmText,
  neighborhoodText,
  ownScaleText,
  seedText,
  tasteNeighborsText,
  tmdbRecommendationText,
  groupPickText,
  listText,
  TMDB_COLLECTION_WORDING,
} from '../../evidence/wording.ts'
import { entryLinks, type EntryLink } from '../../catalog/tmdb-choices.ts'
import { FILMES_SOURCE, WATCHLIST_SERVICES } from '../../people/people.ts'
import {
  text,
  kindOf,
  num,
  numOrNull,
  textOrNull,
  LINK_PREDICATE,
} from '../../sqlite/row.ts'
import {
  candidatesJson,
  type Signal,
  scaleOf,
  type Round,
  noNeighbourRowSql,
  strongest,
  type Mood,
  SLIDERS,
  moodLines,
  tag,
} from '../preferences.ts'
import { factId, pyFloat, pyInt, pythonError } from '../../compat/text.ts'
import { SEEN_AGAINST } from '../../people/actions.ts'
import { Environment, engineError } from '../../runtime/EngineError.ts'
import { giveTurn } from '../../runtime/RankingTurns.ts'
import type { Connection, Row } from '../../sqlite/Sqlite.ts'
import {
  displayTitleSql,
  labelAsIs,
  portugueseLabelSql,
  type GenreLabel,
} from '../../catalog/title.ts'
import { ownRatings, predictRatings } from '../similarity.ts'
import { pyStrValue, type YamlMapping } from '../../data/yaml.ts'
import { readSession, sessionIds } from '../../sessions/file.ts'
import { everyAttendee, explicitSwapsOf } from '../../sessions/facts.ts'

// The watchlist [watchlist]: a film the Presente put on her Letterboxd, Trakt or Simkl (#299) watchlist is a
// Declarado in her favour, moderate (#280); her TV Time list too (#300), and her IMDb Watchlist (#643).
//
// One Evidence per film, the latest entry; the base is `[people] statement_weight`, like a Declarado about an
// entity. A Já visto of the film wins (the `ja_vistos` view, the same as the Já visto signal): a film she has seen
// is no longer one she wants to see.
//
// The Lista do Finder (#564), kept in her file, is one more source: "está na sua lista do Finder" when she added
// the film, "está na lista do Finder" when someone else did, whose name goes in the Fonte.

const wording = (list: string, at = 'na '): PluralWording => ({
  one: `está ${at}${list}`,
  many: `estão ${at}${list}`,
  start: true,
})

/** Each import's line, by the start of its `fato_id`; another CSV's
 * (#645) names no site. */
const LINE: Readonly<Record<string, PluralWording>> = {
  ...Object.fromEntries(
    Object.entries(WATCHLIST_SERVICES).map(([key, name]) => [
      key,
      wording(`lista do ${name}`),
    ]),
  ),
  csv: wording('numa lista importada', ''),
}

/** The Lista do Finder' lines: she added the film, or someone else did. */
const OWN = wording('sua lista do Finder')
const OTHERS = wording('lista do Finder')

/** The plurals of the watchlist's lines. */
export const WATCHLIST_PLURALS: ReadonlyArray<PluralWording> = [
  ...Object.values(LINE),
  OWN,
  OTHERS,
]

/** The line of a row, by its fato_id and its Fonte. */
const lineOf = (factId: string, source: string): PluralWording | undefined => {
  const start = factId.slice(0, factId.indexOf(':'))
  if (start !== FILMES_SOURCE) return LINE[start]
  return source === FILMES_SOURCE ? OWN : OTHERS
}

/** The entries of the current watchlists (`w`) a Já visto has not taken
 * off: each import replaces its earlier list, and a seen film is no longer
 * wanted. The Restrição `watchlist_only` reads the same (#504). */
export const WANTED = `
    FROM watchlist w
    WHERE NOT EXISTS (
        SELECT 1 FROM ja_vistos j WHERE j.pessoa = w.pessoa AND j.filme_id = w.filme_id)`

// Someone else's entry on the Lista do Finder names her in the Fonte.
const LATEST = `
SELECT filme_id, fato_id, data,
       CASE WHEN p.nome IS NULL THEN fonte ELSE '${FILMES_SOURCE}, por ' || p.nome END AS fonte
FROM (
    SELECT *, row_number() OVER (PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    ${WANTED}
      AND w.pessoa = ?
      AND w.filme_id IN (SELECT value FROM json_each(?))
) LEFT JOIN pessoas p ON fonte = '${FILMES_SOURCE}, por ' || p.slug
WHERE ordem = 1 ORDER BY filme_id
`

const watchlist: Signal = {
  module: 'watchlist',
  forPerson: (round, person) =>
    Effect.map(round.db.all(LATEST, person, candidatesJson(round)), (rows) =>
      rows.flatMap((row) => {
        const factId = text(row, 'fato_id')
        const line = lineOf(factId, text(row, 'fonte'))
        if (line === undefined) return []
        return [
          makeEvidence({
            person,
            filmId: text(row, 'filme_id'),
            text: line.one,
            source: text(row, 'fonte'),
            date: text(row, 'data'),
            strength: watchlistStrength(),
            kind: 'stated',
            factId,
            base: round.weights.people.statement_weight,
          }),
        ]
      }),
    ),
}

// The Lista da Casa (#502): in a Session of a Casa, each film on the Casa's list gets the line "na lista da Casa
// (Iara pôs)" and the bonus `[household_list] weight` on the Regra's score, as a Clima's. It is not a Fato and
// changes nobody's utility: a Já visto still weighs against.

/** The `fato_id` prefix of the line, which the Session keeps apart. */
export const HOUSEHOLD_LIST_TABLE = 'household_list'

const householdList: Signal = {
  module: 'lista_da_casa',
  forFilm: (round) =>
    Effect.succeed(
      [...(round.householdList ?? [])]
        .filter(([film]) => round.candidates.has(film))
        .map(([filmId, by]) =>
          makeEvidence({
            person: null,
            filmId,
            text: `na lista da Casa (${by} pôs)`,
            source: 'Casa',
            date: round.today,
            strength: householdListStrength(),
            kind: 'metadata',
            factId: factId(HOUSEHOLD_LIST_TABLE, filmId),
            base: round.weights.household_list.weight,
            countsAsFact: false,
          }),
        ),
    ),
}

// Já visto [seen]: the Pessoa already watched the Candidate. A line that says so ("já viu", the Cartaz's JÁ VI),
// always strong, that weighs nothing (#996): the utility leaves it out, and "Só filmes que ninguém viu" (`unseen`,
// on by default in a Sessão) is what keeps a seen film off the list (`recomendacao/sinais/ja_visto.py` weighed it
// against).
//
// Reads the `ja_vistos` view, the same as the "sem Já visto" Restrição: every Nota of the Pessoa and the `ja_visto`
// rows (Feedback, watched imports and history), but a film she would rewatch (`people/rewatch.ts`). One Evidence
// per film: the latest record.

/** A Já visto's line, and its plural. */
export const SEEN_PLURAL: PluralWording = {
  one: 'já viu',
  many: 'já viram',
  start: true,
}

const SEEN_LATEST = `
SELECT filme_id, fato_id, tipo, data, fonte FROM (
    SELECT *, row_number() OVER (PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    FROM ${SEEN_AGAINST} WHERE pessoa = ?
) WHERE ordem = 1 ORDER BY filme_id
`

const seen: Signal = {
  module: 'ja_visto',
  forPerson: (round, person) =>
    Effect.map(round.db.all(SEEN_LATEST, person), (rows) =>
      rows
        .filter((row) => round.candidates.has(text(row, 'filme_id')))
        .map((row) =>
          makeEvidence({
            person,
            filmId: text(row, 'filme_id'),
            text: SEEN_PLURAL.one,
            source: text(row, 'fonte'),
            date: text(row, 'data'),
            strength: SEEN_STRENGTH,
            kind: kindOf(text(row, 'tipo')),
            factId: text(row, 'fato_id'),
            base: 0,
            seen: true,
          }),
        ),
    ),
}

export const AwardsToml = Schema.Record(
  Schema.String,
  Schema.Struct({ win: Schema.String, nomination: Schema.String }),
)

// The prizes (#281): one line per prize of `config/awards.toml` the film won or was nominated for. Not a Fato. The
// title's page and TV cards read it. The Owner took it out of the Recomendação (#4017).

const awardRows = (round: Round, ids: readonly string[]) =>
  round.db.all(
    `SELECT filme_id, entidade_id, predicado, fato_id, fonte, data
       FROM arestas
      WHERE ${round.few ? '+' : ''}entidade_id IN (SELECT value FROM json_each(?))
        AND predicado IN ('premio', 'indicacao')
        ${round.few ? 'AND filme_id IN (SELECT value FROM json_each(?))' : ''}
      ORDER BY filme_id, predicado DESC, entidade_id, data DESC, fato_id`,
    JSON.stringify(ids),
    ...(round.few ? [candidatesJson(round)] : []),
  )

/** A prize a film won or was nominated for, with its edge. */
interface FilmAward {
  readonly filmId: string
  readonly award: PageAward
  readonly row: Row
}

/** A prize as the title's page gives it. */
export interface PageAward {
  /** Its key in `config/awards.toml`. */
  readonly id: string
  /** "Palma de Ouro", won or not. */
  readonly name: string
  readonly won: boolean
  /** "Palma de Ouro", "indicado à Palma de Ouro". */
  readonly text: string
}

/** Each prize once: a win says more than a nomination for the same one. */
export const filmAwards = Effect.fnUntraced(function* (round: Round) {
  if (round.candidates.size === 0) return []
  const labels = yield* (yield* Environment).readConfig('awards', AwardsToml)
  const seen = new Set<string>()
  const found: FilmAward[] = []
  // A win comes first.
  for (const row of yield* awardRows(round, Object.keys(labels))) {
    const filmId = String(row['filme_id'])
    const id = String(row['entidade_id'])
    if (!round.candidates.has(filmId) || seen.has(`${filmId} ${id}`)) continue
    seen.add(`${filmId} ${id}`)
    // The query reads only the prizes of the config.
    const { win, nomination } = labels[id]!
    const won = row['predicado'] === 'premio'
    const award = { id, name: win, won, text: won ? win : nomination }
    found.push({ filmId, award, row })
  }
  return found
})

export const awards: Signal = {
  module: 'premios',
  forFilm: (round) =>
    Effect.map(filmAwards(round), (found) =>
      found.map(({ filmId, award, row }) =>
        makeEvidence({
          person: null,
          filmId,
          text: award.text,
          source: String(row['fonte']),
          date: String(row['data']),
          strength: awardStrength(),
          kind: 'metadata',
          factId: factId('awards', String(row['fato_id'])),
          base: 0,
          countsAsFact: false,
        }),
      ),
    ),
}

// The curated lists (#411): a film in the Criterion Collection (edge `colecao`, from Wikidata) or in the main
// competition of a festival (edge `competicao`, from the English Wikipedia) gets one line per list of
// `config/curated_lists.toml`, as the awards (#281). Not a Fato. Only the title's page reads it: it left the
// Recomendação with no measured gain (#3823).

export const CuratedListsToml = Schema.Record(
  Schema.String,
  Schema.Struct({
    name: Schema.String,
    label: Schema.String,
    top_prize: Schema.optionalKey(Schema.String),
  }),
)

/** A curated list as the title's page gives it. */
export interface PageList {
  /** Its key in `config/curated_lists.toml`. */
  readonly id: string
  /** "Criterion Collection". */
  readonly name: string
  /** "na Criterion Collection". */
  readonly text: string
}

/** The lists `film` is on, but the competition of a festival whose top prize
 * it won or was nominated for: that already says it competed there. */
export const curatedLists = Effect.fnUntraced(function* (
  db: Connection,
  film: string,
) {
  const lists = yield* (yield* Environment).readConfig(
    'curated_lists',
    CuratedListsToml,
  )
  const rows = yield* db.all(
    `SELECT DISTINCT entidade_id, predicado IN ('premio', 'indicacao') AS premio
       FROM arestas
      WHERE filme_id = ?
        AND predicado IN ('colecao', 'competicao', 'premio', 'indicacao')
      ORDER BY predicado, entidade_id`,
    film,
  )
  const [prizes, on] = [1, 0].map(
    (prize) =>
      new Set(
        rows
          .filter((row) => num(row, 'premio') === prize)
          .map((row) => text(row, 'entidade_id')),
      ),
  ) as [Set<string>, Set<string>]
  return [...on].flatMap((id): PageList[] => {
    const list = lists[id]
    if (!list || (list.top_prize && prizes.has(list.top_prize))) return []
    return [{ id, name: list.name, text: list.label }]
  })
})

// The IMDb rating bonus: a film line for the Candidate rated above the minimum
// (`recomendacao/sinais/nota_imdb.py`).
//
// The bonus is `[imdb_rating] weight × (rating − minimum) / (10 − minimum)`, with `[catalog] min_imdb_rating`: a
// film at the limit gets 0, a 10 the whole weight. Like the Clima's, it adds to the Regra's score and never to
// anyone's utility (the Dono's decision of 2026-11-22). The line does not count as a Fact: a film with only it is
// still "só palpites".

/** The `fato_id` prefix of the line, which tells it apart in the output. */
export const IMDB_RATING_TABLE = 'nota_imdb'

const imdbRating: Signal = {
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

// MovieLens item-item neighbourhood: a Pessoa's Nota → MovieLens neighbour → Candidate
// (`recomendacao/sinais/vizinhanca.py`).
//
// Each Nota in favour of the Pessoa on a film X (by its percentile on her scale), or her stated "ama", is a seed.
// For each neighbour Y of X that is a Candidate, one review Evidence: "deu 10 de 10 a X; das 3.104 pessoas que
// deram 8 ou mais a ele, 64% fizeram o mesmo com este" (on the 1 to 10 scale, #272). A Nota under 8 of 10 that her
// percentile reads for her says so, and the share says "deram 8 ou mais a este" (`wording.ts`, #272). The strength
// comes from the base and the lift (the share over the Candidate's base rate of 4+, #519), capped by the seed's
// strength; a Nota seed's Decaimento (`decay.ts`) scales the weight. A stated rating opens the line as on the
// content path and has the stated seed strength. A rating against is not a seed: liking Y when you liked X says
// nothing about someone who did not like X.

/** What a seed gives besides its strength: how much it faded, and the title
 * the picture shows when it is a Nota of hers. */
interface SeedExtras {
  readonly decay?: number
  readonly picture?: PictureOf | null
}

/** The review Evidence of a `vizinhos` row (`candidato`, `fato_id`, `base`,
 * `ambos`, `fonte`, `data`, and the Candidate's `avaliacoes` and `altas`
 * from `altas_movielens`) for a seed of strength `seed`, or none when its
 * base and lift say too little (#519). `line` writes it from the base and
 * the share; `decay` scales the weight. The Escolha de grupo's seeds
 * (`group-pick.ts`) go through it too. */
const neighborEvidence = (
  round: Round,
  person: string,
  row: Row,
  seed: Strength,
  line: (base: number, both: number) => string,
  { decay = 1, picture = null }: SeedExtras = {},
) => {
  const base = num(row, 'base')
  const both = num(row, 'ambos')
  const rated = numOrNull(row, 'avaliacoes')
  const { lift_strong, lift_moderate, lift_weak } = round.weights.neighbors
  const strength = neighborStrength(
    base,
    both,
    rated === null ? null : { rated, high: num(row, 'altas') },
    { strong: lift_strong, moderate: lift_moderate, weak: lift_weak },
    seed,
  )
  if (strength === null) return []
  return [
    makeEvidence({
      person,
      filmId: text(row, 'candidato'),
      text: line(base, both),
      source: text(row, 'fonte'),
      date: text(row, 'data'),
      strength,
      kind: 'review',
      factId: text(row, 'fato_id'),
      picture,
      base: round.weights.neighbors.weight * decay,
    }),
  ]
}

/** The neighbours of the seed films that are Candidates. The `+` keeps SQLite
 * on the seeds (vizinhos has no index on `vizinho_id`), with the Candidates as
 * a membership test. */
const NEIGHBORS = `
SELECT v.filme_id AS semente, v.vizinho_id AS candidato, v.fato_id, v.base, v.ambos, v.fonte, v.data,
       a.avaliacoes, a.altas
FROM vizinhos v
LEFT JOIN altas_movielens a ON a.filme_id = v.vizinho_id
WHERE v.filme_id IN (SELECT value FROM json_each(?1))
  AND +v.vizinho_id IN (SELECT value FROM json_each(?2))
ORDER BY v.vizinho_id, v.fato_id
`

/** A Nota she gave: no "ama" nor pairwise answer. */
const isGivenNota = (kind: SeedKind, row: Row): boolean =>
  kind === 'rating' && num(row, 'par_a_par') !== 1

/** The neighbours of `films` that are Candidates, each with the seed film it
 * comes from (`semente`). */
const neighborsOf = (round: Round, films: Iterable<string>) =>
  round.db.all(NEIGHBORS, JSON.stringify([...films]), candidatesJson(round))

/** The Nota seed of `filmId` from its row (`nota`, `nota_data`, `sessao`,
 * `par_a_par`, `nota_tipo`, `titulo` and `ano`, which may be null): its
 * strength, the line's opening ("deu 9 de 10 a X (2021)", with her own
 * scale's words) and its Decaimento; null for a Nota against, which seeds
 * nothing. The TMDB recommendations (`tmdb-recommendations.ts`) read their
 * seeds the same way. */
const neighborSeed = (
  round: Round,
  person: string,
  filmId: string,
  row: Row,
) => {
  const kind = kindOf(text(row, 'nota_tipo')) as SeedKind
  const rating = num(row, 'nota')
  const [strength, direction] = seedStrength(
    kind,
    scaleOf(round, person),
    rating,
    text(row, 'nota_data'),
    round.today,
    {
      fromFeedback: textOrNull(row, 'sessao') !== null,
      pairwise: num(row, 'par_a_par') === 1,
    },
  )
  if (direction < 0) return null
  const film = filmText(text(row, 'titulo'), numOrNull(row, 'ano'))
  const picture: PictureOf | null = isGivenNota(kind, row)
    ? { kind: 'titles', titles: [filmId] }
    : null
  return {
    strength,
    film,
    opening: `${seedText(kind, rating, film)}${ownScaleText(kind, rating, [strength, direction])}`,
    belowCut: belowNeighborhoodCut(kind, rating),
    picture,
    decay: seedDecay(
      kind,
      text(row, 'nota_data'),
      round.today,
      round.weights.rating_decay,
    ),
  }
}

const neighbors: Signal = {
  module: 'vizinhanca',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      // Each Nota is read and worded once, whatever the neighbours it has, and
      // the neighbours of one against her are not read at all (#4543).
      const seeds = new Map<
        string,
        NonNullable<ReturnType<typeof neighborSeed>>
      >()
      for (const row of yield* ownRatings(round.db, person)) {
        if (row['titulo'] === null) continue
        const film = text(row, 'filme_id')
        const seed = neighborSeed(round, person, film, row)
        if (seed !== null) seeds.set(film, seed)
      }
      if (seeds.size === 0) return []
      return (yield* neighborsOf(round, seeds.keys())).flatMap((row) => {
        const seed = seeds.get(text(row, 'semente'))!
        return neighborEvidence(
          round,
          person,
          row,
          seed.strength,
          (base, both) =>
            `${seed.opening}; ${neighborhoodText(base, both, seed.belowCut)}`,
          seed,
        )
      })
    }),
}

// Vizinhos de gosto [taste neighbours] (#174): what the MovieLens users closest to the Pessoa gave each Candidate
// (`../taste-neighbors.ts`).
//
// One review Evidence per Candidate that enough neighbours rated: "23 pessoas de gosto parecido deram 4,3 em média
// a este filme". Its base is `[taste_neighbors] weight × 2 × (percentile − 0.5)`: for the film above her median,
// against below it, and nothing within `neutral_band` of it. It fades with the raters' freshness, the Decaimento of
// her Notas the match rests on, as a Nota seed fades on the content path. The strength comes from the ruler, by how
// many neighbours rated it, how much they agree and how many films they share with her.

/** The `fato_id` prefix of the line: one per Pessoa and film. */
export const TASTE_NEIGHBORS_TABLE = 'vizinhos_de_gosto'

const tasteNeighbors: Signal = {
  module: TASTE_NEIGHBORS_TABLE,
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const { weight, neutral_band } = round.weights.taste_neighbors
      if (!weight) return []
      const origin = yield* round.db.get(
        'SELECT fonte, data FROM fonte_gosto_movielens LIMIT 1',
      )
      if (origin === undefined) return []
      const out: Evidence[] = []
      for (const [filmId, p] of yield* predictRatings(round, person)) {
        const tilt = p.percentile - 0.5
        if (Math.abs(tilt) < neutral_band) continue
        const strength = tasteNeighborsStrength(p.raters, p.spread, p.overlap)
        if (strength === null) continue
        out.push(
          makeEvidence({
            person,
            filmId,
            text: tasteNeighborsText(p.raters, p.meanRating),
            source: text(origin, 'fonte'),
            date: text(origin, 'data'),
            strength,
            kind: 'review',
            factId: factId(TASTE_NEIGHBORS_TABLE, person, filmId),
            picture: { kind: 'people' },
            base: weight * 2 * tilt * p.freshness,
          }),
        )
      }
      return out
    }),
}

// TMDB recommendations are a weak fallback neighbourhood for films with no MovieLens row, whether as the seed or as
// the recommended Candidate (#1406): "deu 9 de 10 a A (2023); o TMDB recomenda este a quem viu A (2023)". The seed
// reads as the MovieLens neighbourhood's (`neighborSeed`); the list has no counts, so no lift, and the Força is the
// ruler's `tmdbRecommendationStrength`.

const RECOMMENDATIONS = `
SELECT r.fato_id, r.recomendado_id AS candidato, r.fonte, r.data,
       n.filme_id AS semente, n.nota, n.data AS nota_data, n.sessao,
       n.par_a_par, n.tipo AS nota_tipo,
       ${displayTitleSql('f')} AS titulo, f.ano
  FROM notas_vigentes n
  JOIN recomendacoes_tmdb r ON r.filme_id = n.filme_id
  JOIN filmes f ON f.id = n.filme_id
 WHERE n.pessoa = ?1
   AND +r.recomendado_id IN (SELECT value FROM json_each(?2))
   AND ${noNeighbourRowSql('r.filme_id', 'r.recomendado_id')}
 ORDER BY r.filme_id, r.posicao, r.recomendado_id
`

const evidence = (round: Round, person: string, row: Row) => {
  const seed = neighborSeed(round, person, text(row, 'semente'), row)
  if (seed === null) return []
  return [
    makeEvidence({
      person,
      filmId: text(row, 'candidato'),
      text: `${seed.opening}; ${tmdbRecommendationText(seed.film)}`,
      source: text(row, 'fonte'),
      date: text(row, 'data'),
      strength: tmdbRecommendationStrength(),
      kind: 'review',
      factId: text(row, 'fato_id'),
      picture: seed.picture,
      base: round.weights.neighbors.weight * seed.decay,
    }),
  ]
}

const tmdbRecommendations: Signal = {
  module: 'recomendacoes_tmdb',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const rows = yield* round.db.all(
        RECOMMENDATIONS,
        person,
        candidatesJson(round),
      )
      return rows.flatMap((row) => evidence(round, person, row))
    }),
}

// The group-or-alone bonus: a film line by the Session's size (`recomendacao/sinais/grupo.py`). With 2 or more
// Presentes, a Candidate with a "group" tag (`group_alone.toml`) gets "para ver em grupo"; with one, one with an
// "alone" tag gets "para ver sozinho". Only a bonus: the film of the other axis loses nothing. One line per film,
// the strongest (`tags.ts`). The weight is `[group]`.

const GroupAloneToml = Schema.Struct({
  group: Schema.optionalKey(Schema.Array(Schema.String)),
  alone: Schema.optionalKey(Schema.Array(Schema.String)),
})

const group: Signal = {
  module: 'grupo',
  forFilm: (round) =>
    Effect.gen(function* () {
      const axes = yield* (yield* Environment).readConfig(
        'group_alone',
        GroupAloneToml,
      )
      const inGroup = round.attendees.length > 1
      const tags = (inGroup ? axes.group : axes.alone) ?? []
      return yield* strongest(
        round,
        inGroup ? 'para ver em grupo' : 'para ver sozinho',
        tags.map((tag) => tag.toLowerCase()),
        [],
        round.weights.group.weight,
      )
    }),
}

// Época do grupo (#536): a film older than what the Presentes usually see loses `[era] weight` from the Regra's
// score, with the line "mais antigo do que o grupo costuma ver". The floor is the `percentile` of the years of the
// films they have a Nota or a Já visto for, pooled (each film once); with fewer than `min_films` of them it is
// `default_floor`. A film line about no one: never removes the film and is not a Fact. A request that speaks of the
// year (a year Restrição, or the Novo ↔ Clássico slider of map #455) replaces it: the round then has `yearAsked`.

/** The `fato_id` prefix of the line. */
const GROUP_ERA_TABLE = 'epoca_do_grupo'

const TEXT = 'mais antigo do que o grupo costuma ver'

/** The release years of the films the Presentes have seen, oldest first. */
const yearsSeen = (round: Round) =>
  Effect.map(
    round.db.all(
      `SELECT f.ano FROM filmes f
        WHERE f.ano IS NOT NULL
          AND f.id IN (SELECT filme_id FROM ja_vistos
                        WHERE pessoa IN (SELECT value FROM json_each(?)))
        ORDER BY f.ano`,
      JSON.stringify(round.attendees),
    ),
    (rows) => rows.map((row) => num(row, 'ano')),
  )

/** The year a film must reach not to lose the penalty. */
const eraFloor = (round: Round) =>
  Effect.map(yearsSeen(round), (years) => {
    const { percentile, min_films, default_floor } = round.weights.era
    if (years.length < min_films) return default_floor
    return years[Math.floor(percentile * (years.length - 1))] ?? default_floor
  })

const groupEra: Signal = {
  module: 'epoca_do_grupo',
  forFilm: (round) =>
    Effect.gen(function* () {
      const { weight } = round.weights.era
      if (!weight || round.yearAsked || round.candidates.size === 0) return []
      const floor = yield* eraFloor(round)
      return [...round.candidates.values()]
        .filter((film) => film.year !== null && film.year < floor)
        .map((film) =>
          makeEvidence({
            person: null,
            filmId: film.id,
            text: TEXT,
            source: null,
            date: round.today,
            strength: groupEraStrength(),
            kind: 'metadata',
            factId: factId(GROUP_ERA_TABLE, film.id, pyInt(floor)),
            base: -weight,
            countsAsFact: false,
          }),
        )
    }),
}

// Escolha de grupo [group pick] → MovieLens neighbour → Candidate (#415).
//
// Each film of a group the Pessoa picked on the Link da Sessão is a seed of the MovieLens neighbourhood, like a
// Nota in her favour (`neighbors.ts`), but weak (`groupPickStrength`): she said the group is most like her, not
// that she saw or liked the film. For each neighbour Y of a group's film X that is a Candidate, one review
// Evidence: "escolheu o grupo de Up, Amélie e A Vida É Bela; das 3.104 pessoas que deram 8 ou mais a Up (2009), 64%
// fizeram o mesmo com este". No Decaimento: a pick is no Nota.
//
// A film she has a Nota for seeds through her Nota instead; a film in two of her picks seeds once, by the latest.

/** Each pick's films, with their titles, in order. */
const PICKS = `
SELECT e.fato_id, e.filme_id, e.ordem, COALESCE(${displayTitleSql('f')}, e.filme_id) AS titulo, f.ano
FROM escolhas_de_grupo e LEFT JOIN filmes f ON f.id = e.filme_id
WHERE e.pessoa = ?
ORDER BY e.data DESC, e.fato_id, e.ordem
`

interface Seed {
  /** The group's films' titles, for the line. */
  readonly titles: ReadonlyArray<string>
  /** The seed film, with its year. */
  readonly film: string
}

const groupPick: Signal = {
  module: 'escolha_de_grupo',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const rows = yield* round.db.all(PICKS, person)
      if (rows.length === 0) return []
      const rated = new Set(
        (yield* round.db.all(
          'SELECT filme_id FROM notas_vigentes WHERE pessoa = ?',
          person,
        )).map((row) => text(row, 'filme_id')),
      )
      const titles = new Map<string, string[]>()
      for (const row of rows) {
        const id = text(row, 'fato_id')
        titles.set(id, [...(titles.get(id) ?? []), text(row, 'titulo')])
      }
      // The latest pick of each film, as the rows come.
      const seeds = new Map<string, Seed>()
      for (const row of rows) {
        const film = text(row, 'filme_id')
        if (rated.has(film) || seeds.has(film)) continue
        seeds.set(film, {
          titles: titles.get(text(row, 'fato_id'))!,
          film: filmText(text(row, 'titulo'), numOrNull(row, 'ano')),
        })
      }
      return (yield* neighborsOf(round, seeds.keys())).flatMap((row) => {
        const seed = seeds.get(text(row, 'semente'))!
        return neighborEvidence(
          round,
          person,
          row,
          groupPickStrength(),
          (base, both) => groupPickText(seed.titles, seed.film, base, both),
        )
      })
    }),
}

// Trocado recente (#522): a film the Dono or a Presente swapped by choice in another Session of the last
// `[recent_swaps] days`, with one of today's Presentes there, loses `weight` from the Regra's score per such
// Session, up to `max_sessions`. A film line about no one, as the IMDb rating's: it never removes the film and is
// not a Fact. A deleted Session does not count, nor the swap of a film some Presente of that Session saw since it
// opened (`trocar: já vi`).

/** The `fato_id` prefix of the line. */
export const RECENT_SWAPS_TABLE = 'trocado_recente'

const DAY = 86_400_000

const withinDays = (date: string, today: string, days: number): boolean => {
  const age = (Date.parse(today) - Date.parse(date)) / DAY
  return Number.isFinite(age) && age >= 0 && age <= days
}

/** The Session's films Trocados by choice among the round's Candidates,
 * when it is recent and shares a Presente with today. */
const swapsOf = (round: Round, front: YamlMapping) =>
  Effect.gen(function* () {
    const date = pyStrValue(front.get('date') ?? null)
    const { days } = round.weights.recent_swaps
    const attendees = [...everyAttendee(front)]
    if (
      !withinDays(date, round.today, days) ||
      !attendees.some((p) => round.attendees.includes(p))
    )
      return []
    const swaps = [...explicitSwapsOf(front)].filter((id) =>
      round.candidates.has(id),
    )
    if (swaps.length === 0) return []
    const seen = yield* round.db.all(
      `SELECT DISTINCT filme_id FROM ja_vistos
        WHERE pessoa IN (SELECT value FROM json_each(?))
          AND filme_id IN (SELECT value FROM json_each(?))
          AND data >= ?`,
      JSON.stringify(attendees),
      JSON.stringify(swaps),
      date,
    )
    const seenIds = new Set(seen.map((row) => text(row, 'filme_id')))
    return swaps.filter((id) => !seenIds.has(id)).map((id) => ({ id, date }))
  })

/** Film → how many recent Sessions Trocaram it, and the latest date. */
const recentSwapCounts = (round: Round) =>
  Effect.gen(function* () {
    const counts = new Map<string, { sessions: number; date: string }>()
    const ids = yield* sessionIds.pipe(Effect.orElseSucceed(() => []))
    for (const id of ids) {
      if (id === round.session) continue
      const session = yield* readSession(id).pipe(
        Effect.orElseSucceed(() => null),
      )
      if (session === null) continue
      for (const swap of yield* swapsOf(round, session.frontmatter)) {
        const before = counts.get(swap.id)
        counts.set(swap.id, {
          sessions: (before?.sessions ?? 0) + 1,
          date:
            before !== undefined && before.date > swap.date
              ? before.date
              : swap.date,
        })
      }
    }
    return counts
  })

const sessionsText = (n: number) =>
  n === 1 ? 'trocado em 1 Sessão recente' : `trocado em ${n} Sessões recentes`

const recentSwaps: Signal = {
  module: 'trocado_recente',
  forFilm: (round) =>
    Effect.gen(function* () {
      const { weight, max_sessions } = round.weights.recent_swaps
      if (!weight || round.candidates.size === 0) return []
      const out: Evidence[] = []
      for (const [filmId, { sessions, date }] of yield* recentSwapCounts(round))
        out.push(
          makeEvidence({
            person: null,
            filmId,
            text: sessionsText(sessions),
            source: null,
            date,
            strength: recentSwapStrength(),
            kind: 'metadata',
            factId: factId(RECENT_SWAPS_TABLE, filmId, date),
            base: -weight * Math.min(sessions, max_sessions),
            countsAsFact: false,
          }),
        )
      return out
    }),
}

// The Clima [mood] bonus: a film line for each Clima asked for that the film backs
// (`recomendacao/sinais/clima.py`). Each Clima of the vocabulary has MovieLens tags and genres; a Candidate gets,
// per Clima, the strongest Evidence among them (`tags.ts`). A Clima of popularity has neither: its line comes from
// the film's IMDb votes (`mood-lines.ts`, #387). The Evidence has no Pessoa: it adds to the Regra's score, never to
// anyone's utility. The weight is `[mood]`, and `[popularity]` for the votes. A Tag do modelo (#390) pulls too,
// with no line. A tag backs the Clima only if it is one of the film's own (#439, `tags.ts`), and, for a Clima with
// `tag_genres`, only on a film of one of those IMDb genres (#530).

/** Whether a Painel slider pulls to the Clima at its step (#481, #484).
 * The chip then gives way to the slider's line: the larger bonus counts,
 * not the sum, and a step pulling to the Clima is at least the chip's. */
const pulledBySlider = (round: Round, m: Mood): boolean =>
  SLIDERS.some(
    (slider) => slider.pulls?.(round.panel.get(slider.name) ?? 0, m) === true,
  )

const mood: Signal = {
  module: 'clima',
  requested: true,
  forFilm: (round) => {
    const refill = round.refillMoods
    const requested = new Set(round.moods.map((m) => m.name))
    const moods = [
      ...round.moods.filter((m) => !pulledBySlider(round, m)),
      ...(refill?.moods.filter((m) => !requested.has(m.name)) ?? []),
    ]
    return Effect.map(
      Effect.forEach(moods, (m) =>
        Effect.map(moodLines(round, m), (lines) => {
          if (!refill?.moods.some((extra) => extra.name === m.name))
            return lines
          const repeated = requested.has(m.name)
          return lines.flatMap((line) => {
            if (refill.kept(line.filmId)) return repeated ? [line] : []
            return [repeated ? { ...line, base: 2 * line.base } : line]
          })
        }),
      ),
      (lines) => lines.flat(),
    )
  },
}

// The Painel's film lines (#481): each slider's, at the number of its step, in the panel's order
// (`panel/index.ts`). Born after the port, so it runs last.

const panel: Signal = {
  module: 'panel',
  requested: true,
  forFilm: (round) =>
    Effect.map(
      Effect.forEach(SLIDERS, (slider) =>
        slider.forFilm === undefined
          ? Effect.succeed([])
          : slider.forFilm(round, round.panel.get(slider.name) ?? 0),
      ),
      (lines) => lines.flat(),
    ),
}

// The one-hop content path: a Pessoa's Nota → entity → Candidate (`recomendacao/sinais/conteudo.py`).
//
// For each Candidate linked to an entity (an actor, a series) of a title the Pessoa rated, two kinds of Evidence
// come out. The other links left with no measured gain (#3823):
//
// - one per seed rating, with the strength of the rating ruler (its
//   percentile on the Pessoa's scale) and the weight of its Decaimento (by
//   age, `decay.ts`, #173). A stated rating ("love" is 5, "hate" is 1) is a
//   seed of Tipo stated, or report when the Dono said it, with the stated
//   ruler and no Decaimento;
// - one of Tipo metadata for the entity, when there are high ratings, with
//   the strength of how many high ratings the Pessoa has on the same node.
//   A Nota is high by its percentile (`isHighRating`), a stated rating
//   when it is "ama" (5).
//
// Both stay under the link's ceiling (the ruler's `LINK_CEILING`). On the cast, the strength also depends on the
// actor's credit on the Candidate: outside the first 3 IMDb actor credits it is weak at most. On the cast, a
// Candidate with no IMDb genre in common with the seed (with any of the high seeds, for the node) is weak at most
// (`genreStrength`, #535).
//
// The links and their weights are `[path.weight]`, in file order. Each Pessoa's own elo weights of Como o app
// escolhe (#1300) take their place for her Evidências only: Não conta (0) removes the link's Evidence, and any
// other weight only scales the contribution, never the Força. A Declarado about the entity itself does not go
// through here (`stated.ts`) and takes no elo weight.

/** How each link reads. */
const WORDING: Readonly<
  Record<ContentLink, { readonly seed: string; readonly node: string }>
> = {
  cast: { seed: 'também com {}', node: 'com {} no elenco' },
  series: { seed: 'também da série {}', node: 'da série {}' },
}

const isLink = (name: string): name is ContentLink => name in WORDING

/** How many films the node's line names; above it, "entre eles". */
const LIST_MAX = 3

/** A film's IMDb genres, as one column (`generos`) that `genresOf` reads. */
const GENRES = (film: string): string =>
  `(SELECT group_concat(g.genero, ',') FROM generos_imdb g WHERE g.filme_id = ${film}) AS generos`

const genresOf = (row: Row): ReadonlyArray<string> =>
  textOrNull(row, 'generos')?.split(',') ?? []

const SEED_COLUMNS = `n.filme_id,
       n.fato_id AS nota_fato, n.nota, n.data AS nota_data, n.fonte AS nota_fonte,
       n.tipo AS nota_tipo, n.sessao AS nota_sessao, n.par_a_par,
       ${displayTitleSql('f')} AS titulo, f.ano, f.kind`

/** The Pessoa's Notas on films linked to each entity of the predicate; with
 * `entities`, only to those of the JSON list `?3`. */
const seedsSql = (entities = '') => `
SELECT s.entidade_id, e.rotulo AS entidade,
       ${SEED_COLUMNS}, ${GENRES('n.filme_id')}
FROM notas_vigentes n
JOIN arestas s   ON s.filme_id = n.filme_id AND s.predicado = ?1
JOIN entidades e ON e.id = s.entidade_id
JOIN filmes f    ON f.id = n.filme_id
WHERE n.pessoa = ?2${entities}
ORDER BY s.entidade_id, n.nota DESC, f.titulo, f.ano, n.filme_id
`
const SEEDS = seedsSql()
const SEEDS_OF = seedsSql(
  ' AND +s.entidade_id IN (SELECT value FROM json_each(?3))',
)

/** The TMDB collection link (`colecao_tmdb`) uses the series path with its
 * own catalog rows. Wikidata takes precedence for each candidate-seed pair. */
const TMDB_COLLECTION_SEEDS = `
SELECT c.filme_id AS candidato, c.nome AS entidade, c.colecao_id, c.fato_id, c.fonte, c.data,
       ${SEED_COLUMNS}, NULL AS generos
FROM notas_vigentes n
JOIN colecoes_tmdb s ON s.filme_id = n.filme_id
JOIN colecoes_tmdb c ON c.colecao_id = s.colecao_id AND c.filme_id <> s.filme_id
JOIN filmes f ON f.id = n.filme_id
WHERE n.pessoa = ?1 AND +c.filme_id IN (SELECT value FROM json_each(?2))
  AND NOT EXISTS (
    SELECT 1 FROM arestas a
    JOIN arestas b ON b.entidade_id = a.entidade_id AND b.predicado = 'serie'
    WHERE a.predicado = 'serie' AND a.filme_id = c.filme_id AND b.filme_id = s.filme_id
  )
ORDER BY c.filme_id, n.nota DESC, f.titulo, f.ano, n.filme_id
`

/** The films linked to those entities that are still Candidates: the
 * path's Candidates. `?3` is the round's Candidate ids as a JSON list, so
 * the rest of the catalog never reaches JS. */
const EDGE_COLUMNS = `
SELECT c.filme_id AS candidato, c.entidade_id, c.fato_id, c.fonte, c.data
FROM arestas c`

/** `EDGE_COLUMNS` walking the Candidates' edges (`arestas_por_filme`) and
 * testing the entity (the `+`): for many entities. */
const EDGES = `${EDGE_COLUMNS}
WHERE c.predicado = ?1 AND +c.entidade_id IN (
    SELECT s.entidade_id FROM notas_vigentes n
    JOIN arestas s ON s.filme_id = n.filme_id AND s.predicado = ?1
    WHERE n.pessoa = ?2
) AND c.filme_id IN (SELECT value FROM json_each(?3))
ORDER BY c.filme_id, c.entidade_id
`

/** `EDGES` walking the seeds' entities' edges (`arestas_por_entidade`),
 * `?2` as a JSON list, and testing the Candidate (#1059): the same rows,
 * five to ten times faster while the entities are few. */
const EDGES_BY_ENTITY = `${EDGE_COLUMNS}
WHERE c.predicado = ?1 AND c.entidade_id IN (SELECT value FROM json_each(?2))
  AND +c.filme_id IN (SELECT value FROM json_each(?3))
ORDER BY c.filme_id, c.entidade_id
`

/** Every edge of the Candidates, `?2`, whatever it links to: for a round of
 * a `few` titles, whose entities then say which seeds to read. */
const EDGES_OF_FEW = `${EDGE_COLUMNS}
WHERE c.predicado = ?1 AND c.filme_id IN (SELECT value FROM json_each(?2))
ORDER BY c.filme_id, c.entidade_id
`

/** What the Força of a cast edge asks of its Candidate. */
interface CastFacts {
  readonly genres: ReadonlyArray<string>
  /** The actors among its first 3 IMDb credits (`elenco_principal`, spelled
   * out on its two tables so SQLite looks up each film instead of building the
   * whole view); null when IMDb credits nobody on it. */
  readonly principals: ReadonlySet<string> | null
}

const CAST_FACTS = `
SELECT f.value AS filme_id, ${GENRES('f.value')},
       EXISTS (SELECT 1 FROM elenco_principal_imdb p WHERE p.filme_id = f.value) AS creditado,
       (SELECT group_concat(a.item, ',') FROM elenco_principal_imdb p
          JOIN atores_imdb a ON a.imdb = p.ator_imdb
         WHERE p.filme_id = f.value) AS principais
FROM json_each(?) f`

/** The `CastFacts` of the Candidates of `edges`. They read the Catálogo alone,
 * so each film's are read once per database file (`Connection.memo`), and not
 * again on each of its edges, for each Presente (#4543). */
const castFacts = Effect.fnUntraced(function* (
  db: Connection,
  edges: ReadonlyArray<Row>,
) {
  const known = yield* db.memo(
    'cast-facts',
    Effect.sync(() => new Map<string, CastFacts>()),
  )
  const missing = [
    ...new Set(edges.map((row) => text(row, 'candidato'))),
  ].filter((film) => !known.has(film))
  for (const films of Arr.chunksOf(missing, CANDIDATES_PER_TURN)) {
    yield* giveTurn
    for (const row of yield* db.allAlone(CAST_FACTS, JSON.stringify(films)))
      known.set(text(row, 'filme_id'), {
        genres: genresOf(row),
        principals:
          num(row, 'creditado') === 0
            ? null
            : new Set(textOrNull(row, 'principais')?.split(',')),
      })
  }
  return known
})

/** Up to how many seed entities a link walks them (`EDGES_BY_ENTITY`):
 * on the real Catálogo, a Pessoa with a thousand Notas has some 9,700
 * actors, where walking the Candidates wins, and 900 writers, where it
 * loses. */
const BY_ENTITY_MAX = 2000

const fill = (template: string, entity: string): string =>
  template.replace('{}', () => entity)

/** A high seed: a Nota by its percentile, a stated rating by its value. A
 * pairwise answer's Nota is weak (`seedStrength`), so never high. */
const isHigh = (scale: RatingScale, seed: Row): boolean =>
  kindOf(text(seed, 'nota_tipo')) === 'rating'
    ? num(seed, 'par_a_par') === 0 && isHighRating(scale, num(seed, 'nota'))
    : num(seed, 'nota') >= HIGH_RATING

/** The metadado agregado's "a que deu nota alta", and its plural. */
export const HIGH_RATINGS_PLURAL: PluralWording = {
  one: ' a que deu nota alta',
  many: ' a que deram nota alta',
  start: false,
}

/** What the metadado agregado calls the titles it counts: films, shows
 * (#509) or, with both, titles. */
const titleNoun = (high: ReadonlyArray<Row>, n: number): string => {
  const kinds = new Set(high.map((s) => text(s, 'kind')))
  const [one, many] =
    kinds.size > 1
      ? ['título', 'títulos']
      : kinds.has('show')
        ? ['série', 'séries']
        : ['filme', 'filmes']
  return n === 1 ? one : many
}

/** What a seed is on any edge: it does not depend on the link, so one that
 * reaches thousands of Candidates is read and worded once (#2632). */
interface SeedFacts {
  readonly kind: SeedKind
  readonly date: string
  readonly source: string
  readonly factId: string
  readonly strength: Strength
  /** 1 in favour, -1 against. */
  readonly direction: number
  /** The Decaimento, to multiply by the direction and the link's weight. */
  readonly decay: number
  /** "X (2010)". */
  readonly title: string
  /** The line up to the link: "deu 9 de 10 a X". */
  readonly start: string
  readonly high: boolean
}

/** A seed linked to an entity or a collection. */
interface LinkedSeed {
  readonly row: Row
  readonly film: string
  readonly facts: SeedFacts
  readonly genres: ReadonlyArray<string>
}

type ReadSeed = (row: Row) => LinkedSeed

/** Reads the Pessoa's seeds, each Nota's facts once. */
const seedReader = (round: Round, scale: RatingScale): ReadSeed => {
  const { today, weights } = round
  const facts = (s: Row): SeedFacts => {
    const kind = kindOf(text(s, 'nota_tipo')) as SeedKind
    const rating = num(s, 'nota')
    const date = text(s, 'nota_data')
    const [strength, direction] = seedStrength(
      kind,
      scale,
      rating,
      date,
      today,
      {
        fromFeedback: textOrNull(s, 'nota_sessao') !== null,
        pairwise: num(s, 'par_a_par') === 1,
      },
    )
    const film = filmText(text(s, 'titulo'), numOrNull(s, 'ano'))
    return {
      kind,
      date,
      source: text(s, 'nota_fonte'),
      factId: text(s, 'nota_fato'),
      strength,
      direction,
      decay: seedDecay(kind, date, today, weights.rating_decay),
      title: film,
      start:
        seedText(kind, rating, film) +
        ownScaleText(kind, rating, [strength, direction]),
      high: isHigh(scale, s),
    }
  }
  const read = new Map<string, SeedFacts>()
  return (row) => {
    const id = text(row, 'nota_fato')
    let known = read.get(id)
    if (known === undefined) {
      known = facts(row)
      read.set(id, known)
    }
    return {
      row,
      film: text(row, 'filme_id'),
      facts: known,
      genres: genresOf(row),
    }
  }
}

const highRatings = (high: ReadonlyArray<Row>): string => {
  const n = high.length
  const films = high
    .slice(0, LIST_MAX)
    .map((s) => filmText(text(s, 'titulo'), numOrNull(s, 'ano')))
  const start = `como ${n} ${titleNoun(high, n)}${HIGH_RATINGS_PLURAL.one}`
  return n > LIST_MAX
    ? `${start}, entre eles ${listText(films)}`
    : `${start}: ${listText(films)}`
}

/** One link, as the Evidence of its edges reads it. */
interface LinkPath {
  readonly round: Round
  readonly person: string
  readonly readSeed: ReadSeed
  readonly link: ContentLink
  readonly weight: number
  readonly wording: (typeof WORDING)[ContentLink]
  /** How a reason names the link (#3825). */
  readonly reason: RatedLink['link']
}

/** One edge of a Candidate to an entity, with the seeds linked to it. */
interface Edge {
  readonly row: Row
  readonly candidate: string
  readonly entity: string
  readonly linked: ReadonlyArray<LinkedSeed>
  readonly genres: ReadonlyArray<string>
  readonly adjust: (strength: Strength) => Strength
  /** The elo, the link and the entity id (#1535). */
  readonly link: string
}

const isOwnRating = ({ facts, row }: LinkedSeed): boolean =>
  isGivenNota(facts.kind, row)

/** Her Notas on the titles of the edge's entity (#3825), out of the seeds
 * already read: no "ama" nor pairwise answer, which are no Nota she gave. */
const ratedLink = (path: LinkPath, edge: Edge): RatedLink | null => {
  const films = new Set<string>()
  const kinds = new Set<string>()
  let sum = 0
  let only: string | null = null
  for (const seed of edge.linked) {
    if (!isOwnRating(seed)) continue
    const { row, film, facts } = seed
    if (films.has(film)) continue
    films.add(film)
    kinds.add(text(row, 'kind'))
    sum += num(row, 'nota')
    only = films.size === 1 ? facts.title : null
  }
  const count = films.size
  if (count === 0) return null
  const mean = sum / count
  return {
    link: path.reason,
    name: edge.entity,
    titles: kinds.size > 1 ? 'both' : kinds.has('show') ? 'show' : 'film',
    count,
    mean,
    difference: mean - (scaleOf(path.round, path.person).ownMean ?? mean),
    only,
  }
}

/** An actor or a series, with the titles of it she rated, her highest Notas
 * first. */
const edgePicture = (path: LinkPath, edge: Edge): PictureOf | null => {
  const rated = new Set(edge.linked.filter(isOwnRating).map((s) => s.film))
  const titles = [...rated]
  if (path.link === 'cast')
    return { kind: 'person', person: text(edge.row, 'entidade_id'), titles }
  return titles.length === 0 ? null : { kind: 'titles', titles }
}

interface EvidenceOutput {
  readonly out: Evidence[]
  readonly seeds: Map<string, Evidence>
}

/** The Evidence of each seed on the edge into `seeds`. */
const seedEvidence = (
  path: LinkPath,
  edge: Edge,
  about: Pick<Evidence, 'rated' | 'picture'>,
  seeds: EvidenceOutput['seeds'],
) => {
  const { link, person, weight } = path
  const { weights } = path.round
  const { candidate, linked } = edge
  const end = `, ${fill(path.wording.seed, edge.entity)}`
  for (const { facts, genres } of linked) {
    const { kind, direction, decay } = facts
    const base = weight * direction * decay
    const strength = edge.adjust(
      genreStrength(
        linkStrength(facts.strength, link),
        link,
        sharesGenre(genres, edge.genres),
      ),
    )
    // The same Nota can reach the Candidate through more than one
    // node: the strongest link counts.
    const key = `${candidate}\0${facts.factId}`
    const before = seeds.get(key)
    if (
      before !== undefined &&
      Math.abs(contribution({ base, kind, strength }, weights)) <=
        Math.abs(contribution(before, weights))
    )
      continue
    seeds.set(
      key,
      makeEvidence({
        person,
        filmId: candidate,
        text: facts.start + end,
        source: facts.source,
        date: facts.date,
        strength,
        kind,
        factId: facts.factId,
        link: edge.link,
        ...about,
        base,
      }),
    )
  }
}

/** The seed Evidence of the edge into `seeds`, and its node Evidence into
 * `out`. */
const edgeEvidence = (path: LinkPath, edge: Edge, into: EvidenceOutput) => {
  const { link, person, weight } = path
  const { candidate, linked } = edge
  const about = {
    rated: ratedLink(path, edge),
    picture: edgePicture(path, edge),
  }
  seedEvidence(path, edge, about, into.seeds)

  const high = linked.filter((s) => s.facts.high)
  const nodeStrength = pathStrength(high.length, link)
  if (!nodeStrength) return
  const shares = high.some((s) => sharesGenre(s.genres, edge.genres))
  into.out.push(
    makeEvidence({
      person,
      filmId: candidate,
      text: `${fill(path.wording.node, edge.entity)}, ${highRatings(high.map((s) => s.row))}`,
      source: text(edge.row, 'fonte'),
      date: text(edge.row, 'data'),
      strength: edge.adjust(genreStrength(nodeStrength, link, shares)),
      kind: 'metadata',
      factId: text(edge.row, 'fato_id'),
      link: edge.link,
      ...about,
      base: weight,
    }),
  )
}

/** How many Candidates' edges are read and folded before the event loop gets
 * a turn (#2632): a Pessoa with a thousand Notas has a hundred thousand edges
 * on a link, and one statement for all of them held the loop for a second. */
const CANDIDATES_PER_TURN = 2000

/** The Candidate ids in the order SQLite gives the edges, in JSON lists of
 * `CANDIDATES_PER_TURN`. */
const candidateTurns = (round: Round): ReadonlyArray<string> => {
  const ids = [...round.candidates.keys()].sort()
  const turns: string[] = []
  for (let at = 0; at < ids.length; at += CANDIDATES_PER_TURN)
    turns.push(JSON.stringify(ids.slice(at, at + CANDIDATES_PER_TURN)))
  return turns
}

const byEntityOf = (path: LinkPath, seeds: ReadonlyArray<Row>) =>
  Map.groupBy(seeds.map(path.readSeed), (seed) => text(seed.row, 'entidade_id'))

/** `linkEvidence` from the Candidates' side, for a round of a `few` titles:
 * the entities of a Pessoa with a thousand Notas have tens of thousands of
 * edges, read from all over the file (#3963). */
const fewLinkEvidence = Effect.fnUntraced(function* (
  path: LinkPath,
  into: EvidenceOutput,
) {
  const { db } = path.round
  const predicate = LINK_PREDICATE[path.link]
  yield* giveTurn
  const edges = yield* db.all(
    EDGES_OF_FEW,
    predicate,
    candidatesJson(path.round),
  )
  if (edges.length === 0) return
  const entities = new Set(edges.map((row) => text(row, 'entidade_id')))
  yield* giveTurn
  const byEntity = byEntityOf(
    path,
    yield* db.all(
      SEEDS_OF,
      predicate,
      path.person,
      JSON.stringify([...entities]),
    ),
  )
  yield* addEdges(path, byEntity, edges, into)
})

const linkEvidence = Effect.fnUntraced(function* (
  path: LinkPath,
  turns: ReadonlyArray<string>,
  into: EvidenceOutput,
) {
  const { db } = path.round
  const params = [LINK_PREDICATE[path.link], path.person] as const

  const byEntity = byEntityOf(path, yield* db.all(SEEDS, ...params))
  if (byEntity.size === 0) return

  // Walking the entities costs the same for any number of Candidates.
  const byEntityWalk = byEntity.size <= BY_ENTITY_MAX
  const entities = JSON.stringify([...byEntity.keys()])
  for (const candidates of byEntityWalk
    ? [candidatesJson(path.round)]
    : turns) {
    yield* giveTurn
    const edges = yield* byEntityWalk
      ? db.allAlone(EDGES_BY_ENTITY, params[0], entities, candidates)
      : db.allAlone(EDGES, ...params, candidates)
    yield* giveTurn
    yield* addEdges(path, byEntity, edges, into)
  }
})

/** The Evidence of the stored edges. Only the cast's Força asks about the
 * Candidate (`CastFacts`). */
const addEdges = Effect.fnUntraced(function* (
  path: LinkPath,
  byEntity: ReadonlyMap<string, ReadonlyArray<LinkedSeed>>,
  edges: ReadonlyArray<Row>,
  into: EvidenceOutput,
) {
  const facts =
    path.link === 'cast' ? yield* castFacts(path.round.db, edges) : undefined
  for (const row of edges)
    addEdge(path, byEntity, row, facts?.get(text(row, 'candidato')), into)
})

/** The Evidence of one stored edge, if a seed other than its Candidate is
 * linked to the same entity. */
const addEdge = (
  path: LinkPath,
  byEntity: ReadonlyMap<string, ReadonlyArray<LinkedSeed>>,
  row: Row,
  facts: CastFacts | undefined,
  into: EvidenceOutput,
) => {
  const candidate = text(row, 'candidato')
  const entityId = text(row, 'entidade_id')
  const linked = (byEntity.get(entityId) ?? []).filter(
    (s) => s.film !== candidate,
  )
  const [first] = linked
  if (first === undefined) return
  const principal = facts?.principals?.has(entityId) ?? null
  edgeEvidence(
    path,
    {
      row,
      candidate,
      entity: text(first.row, 'entidade'),
      linked,
      genres: facts?.genres ?? [],
      adjust: (strength) => castStrength(strength, principal),
      link: `${path.link}:${entityId}`,
    },
    into,
  )
}

const collectionEvidence = Effect.fnUntraced(function* (
  path: LinkPath,
  into: EvidenceOutput,
) {
  const { round, person } = path
  const rows = yield* round.db.all(
    TMDB_COLLECTION_SEEDS,
    person,
    candidatesJson(round),
  )
  const byCandidate = Map.groupBy(rows.map(path.readSeed), (seed) =>
    text(seed.row, 'candidato'),
  )
  for (const [candidate, linked] of byCandidate) {
    const row = linked[0]?.row
    if (row === undefined) continue
    edgeEvidence(
      path,
      {
        row,
        candidate,
        entity: text(row, 'entidade'),
        linked,
        genres: [],
        adjust: (strength) => strength,
        // One count per TMDB collection, apart from the Wikidata series
        // (#1535).
        link: `${path.link}:tmdb:${String(row['colecao_id'])}`,
      },
      into,
    )
  }
})

const contentPaths = Effect.fnUntraced(function* (
  round: Round,
  person: string,
) {
  const { weights } = round
  const readSeed = seedReader(round, scaleOf(round, person))
  const paths: LinkPath[] = []
  const own = round.linkWeights?.get(person)

  for (const [link, linkWeight] of Object.entries(weights.path.weight)) {
    if (!isLink(link)) {
      return yield* engineError(
        'invalid_config',
        `[path.weight] ${link}: o caminho de conteúdo não sabe redigir esse predicado`,
      )
    }
    const weight = own?.[link] ?? linkWeight
    if (weight === 0) continue
    const path = {
      round,
      person,
      readSeed,
      link,
      weight,
      wording: WORDING[link],
      reason: link,
    }
    paths.push(path)
  }
  return paths
})

/** What `evaluate` takes out of the content path one at a time: each link,
 * and TMDB's collections apart from the Wikidata series. */
type ContentPart = ContentLink | 'tmdb_collection'

/** Walks the Pessoa's links in order, each part's Evidence into what `into`
 * gives for it. */
const walkContent = Effect.fnUntraced(function* (
  round: Round,
  person: string,
  into: (part: ContentPart) => EvidenceOutput,
) {
  // One link at a time, not in one batch: read together, the edges of
  // every link hold the event loop for seconds (#2632).
  const turns = candidateTurns(round)
  for (const path of yield* contentPaths(round, person)) {
    const output = into(path.link)
    yield* round.few
      ? fewLinkEvidence(path, output)
      : linkEvidence(path, turns, output)
    if (path.link === 'series')
      yield* collectionEvidence(
        {
          ...path,
          wording: TMDB_COLLECTION_WORDING,
          reason: 'tmdbCollection',
        },
        into('tmdb_collection'),
      )
  }
})

const emptyOutput = (): EvidenceOutput => ({ out: [], seeds: new Map() })

const content: Signal = {
  module: 'conteudo',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const all = emptyOutput()
      yield* walkContent(round, person, () => all)
      return [...all.out, ...all.seeds.values()]
    }),
}

/** The content Evidence apart by part (#3822). A Nota that reaches a
 * Candidate through two parts is in both: `strongestSeeds` keeps the one the
 * signal would. */
export const contentByPart = (round: Round, person: string) =>
  Effect.gen(function* () {
    const parts = new Map<ContentPart, EvidenceOutput>()
    yield* walkContent(round, person, (part) => {
      const output = parts.get(part) ?? emptyOutput()
      parts.set(part, output)
      return output
    })
    return [...parts].map(([part, { out, seeds }]) => ({
      part,
      nodes: out,
      seeds: [...seeds.values()],
    }))
  })

/** One film's seed Evidence from several parts, each Nota once, by its
 * strongest link, as `seedEvidence` keeps it. */
export const strongestSeeds = (
  seeds: ReadonlyArray<Evidence>,
  weights: Round['weights'],
): ReadonlyArray<Evidence> => {
  const kept = new Map<string | null, Evidence>()
  for (const seed of seeds) {
    const before = kept.get(seed.factId)
    if (
      before === undefined ||
      Math.abs(contribution(seed, weights)) >
        Math.abs(contribution(before, weights))
    )
      kept.set(seed.factId, seed)
  }
  return [...kept.values()]
}

// Declarados and Relatos about an entity: "adoro os filmes da Sofia Rangel" (`recomendacao/sinais/declarados.py`).
//
// Each Declarado or Relato with a reaction becomes Evidence on each Candidate linked to the entity by some edge.
// The strength comes from the ruler (specific or generic, Declarado or Relato, age); the base is `[people]
// statement_weight`, signed by the reaction.
//
// The ones about a film do not come here: with love or hate they become a stated Nota and enter the content path as
// a seed.

/** The stored `reacao` and its direction. */
const DIRECTION: Readonly<Record<string, 1 | -1>> = {
  ama: 1,
  gosta: 1,
  nao_gosta: -1,
  odeia: -1,
}

/** How the Candidate's link to the entity reads, by stored predicate; any
 * other predicate reads "<predicado>: <entidade>". */
const LINK: Readonly<Record<string, string>> = {
  diretor: 'dirigido por {}',
  elenco: 'com {} no elenco',
  genero: 'do gênero {}',
  // "role: name", the form the Motivo reads (`reason.ts`).
  montador: 'montagem: {}',
  figurinista: 'figurino: {}',
  diretor_de_arte: 'direção de arte: {}',
  // Only TMDB's credits have these (#3820).
  autoria_original: 'autoria original: {}',
  producao_de_elenco: 'produção de elenco: {}',
}

const TABLES = [
  { table: 'declarados', kind: 'stated', opening: 'disse "{}"' },
  { table: 'relatos', kind: 'report', opening: 'segundo o Dono, "{}"' },
] as const

/** "; do gênero faroeste", or nothing for a genre with no Portuguese
 * words (#1058). */
const linkText = (
  predicate: string,
  entity: string,
  genreLabel: GenreLabel,
  portuguese: boolean,
): string => {
  const name = predicate === 'genero' ? genreLabel(entity, portuguese) : entity
  return name === null
    ? ''
    : `; ${(LINK[predicate] ?? `${predicate}: {}`).replace('{}', () => name)}`
}

/** A Declarado or a Relato on a film, by one link of what it speaks of. */
interface StatedLink {
  readonly fact: Row
  readonly film: string
  readonly predicate: string
  /** The entity's label, and whether it is in Portuguese. */
  readonly entity: string
  readonly portuguese: boolean
}

/** The roles of #3811 and the two only TMDB has come last: a director who also
 * edits, or cast the film, is still named as the director. */
const LATER_ROLES = [
  'montador',
  'figurinista',
  'diretor_de_arte',
  'autoria_original',
  'producao_de_elenco',
]

/** The predicates whose entity is a person. */
const OF_PERSON: ReadonlySet<string> = new Set([
  'diretor',
  'roteiro',
  'elenco',
  'fotografia',
  'produtor',
  'criador',
  ...LATER_ROLES,
])

/** The links of a row of `statedLinks`: its own edge, or those of the entry
 * it speaks of. */
const linksOf = (
  row: Row,
  entries: ReadonlyMap<string, ReadonlyArray<EntryLink>>,
): StatedLink[] => {
  if (row['filme_id'] !== null)
    return [
      {
        fact: row,
        film: text(row, 'filme_id'),
        predicate: text(row, 'predicado'),
        entity: text(row, 'entidade'),
        portuguese: num(row, 'entidade_pt') === 1,
      },
    ]
  const order = ({ film, predicate }: EntryLink) =>
    `${film} ${LATER_ROLES.includes(predicate) ? 1 : 0} ${predicate}`
  return (entries.get(text(row, 'alvo')) ?? [])
    .toSorted((a, b) => (order(a) < order(b) ? -1 : 1))
    .map(({ film, predicate, name }) => ({
      fact: row,
      film,
      predicate,
      entity: name,
      portuguese: true,
    }))
}

/** Hers in both tables, each film's best link first: on the Catálogo's
 * entities by their edges and, on someone only TMDB had when she said it
 * (#3820), by TMDB's credits and the match's own links. The first read has
 * those facts too, so only someone with one costs another query. */
const statedLinks = (db: Connection, person: string) =>
  Effect.gen(function* () {
    const tables = yield* Effect.forEach(TABLES, (said) =>
      Effect.map(
        db.all(
          `SELECT d.fato_id, d.data, d.fonte, d.especifico, d.reacao, d.texto,
                  d.alvo, a.filme_id, a.predicado, e.rotulo AS entidade,
                  ${portugueseLabelSql('e')} AS entidade_pt
           FROM ${said.table} d
           LEFT JOIN entidades e ON e.id = d.alvo
           LEFT JOIN arestas a   ON a.entidade_id = e.id
           WHERE d.pessoa = ? AND d.reacao IS NOT NULL
             AND (a.filme_id IS NOT NULL OR d.alvo LIKE 'tmdb-%')
           ORDER BY d.fato_id, a.filme_id,
             a.predicado IN (${LATER_ROLES.map((role) => `'${role}'`).join(', ')}),
             a.predicado`,
          person,
        ),
        (rows) => ({ ...said, rows }),
      ),
    )
    const entries = yield* entryLinks(
      db,
      tables.flatMap(({ rows }) => rows.map((row) => text(row, 'alvo'))),
    )
    return tables.map(({ rows, ...said }) => ({
      ...said,
      links: rows.flatMap((row) => linksOf(row, entries)),
    }))
  })

const stated: Signal = {
  module: 'declarados',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const weight = round.weights.people.statement_weight
      const out: Evidence[] = []
      for (const { kind, opening, links } of yield* statedLinks(
        round.db,
        person,
      )) {
        const seen = new Set<string>()
        for (const { fact, film, predicate, entity, portuguese } of links) {
          const key = `${text(fact, 'fato_id')}\0${film}`
          if (!round.candidates.has(film) || seen.has(key)) continue
          seen.add(key)
          const reaction = text(fact, 'reacao')
          const direction = DIRECTION[reaction]
          if (direction === undefined)
            throw pythonError('KeyError', `'${reaction}'`)
          const genreLabel = round.genreLabel ?? labelAsIs
          out.push(
            makeEvidence({
              person,
              filmId: film,
              text: `${opening.replace('{}', () => text(fact, 'texto'))}${linkText(predicate, entity, genreLabel, portuguese)}`,
              source: text(fact, 'fonte'),
              date: text(fact, 'data'),
              strength: statedStrength(
                kind,
                num(fact, 'especifico') !== 0,
                text(fact, 'data'),
                round.today,
              ),
              kind,
              factId: text(fact, 'fato_id'),
              base: weight * direction,
              picture: OF_PERSON.has(predicate)
                ? { kind: 'person', person: text(fact, 'alvo'), titles: [] }
                : null,
            }),
          )
        }
      }
      return out
    }),
}

// The signals, in Python's module order (`sinais/*.py` sorted by name): that order is the order of each film's
// Evidence and of the sums over it (R8), so a new signal goes in its Python name's place. One born after the port
// has no Python name and goes at the end.

export const SIGNALS: ReadonlyArray<Signal> = [
  mood,
  content,
  stated,
  group,
  seen,
  imdbRating,
  neighbors,
  tasteNeighbors,
  watchlist,
  groupPick,
  householdList,
  recentSwaps,
  groupEra,
  tag,
  panel,
  tmdbRecommendations,
]

/** Each signal's name in the `evaluate` report (#3822); the content path has
 * one per part instead. */
export const SIGNAL_NAMES: ReadonlyMap<Signal, string> = new Map([
  [mood, 'moods'],
  [stated, 'stated'],
  [group, 'group'],
  [seen, 'seen'],
  [imdbRating, 'imdb_rating'],
  [neighbors, 'neighbors'],
  [tasteNeighbors, 'taste_neighbors'],
  [watchlist, 'watchlist'],
  [groupPick, 'group_pick'],
  [householdList, 'household_list'],
  [recentSwaps, 'recent_swaps'],
  [groupEra, 'era'],
  [tag, 'tags'],
  [panel, 'panel'],
  [tmdbRecommendations, 'tmdb_recommendations'],
])
