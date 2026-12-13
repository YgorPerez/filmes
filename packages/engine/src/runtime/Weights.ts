// `weights.toml`, the numbers `avaliar` calibrates (Python's
// weights file, with the English keys of ADR 0002). The Força rules
// are not here: they are fixed in code.
//
// A table whose keys are data (`path.weight`, by predicate) is a `Record`, so
// it keeps the file's key order: the content path walks it in that order, and
// the order of the Evidence follows (risk R8 of #76).

import { Schema } from 'effect'

const Weight = Schema.Finite
const Count = Schema.Int

/** How many of each film's own tags the rebuild keeps in
 * `posicoes_das_tags`: the most `[mood] genome_own_tags` and
 * `movielens_own_tags` can ask for (#439). */
export const OWN_TAG_POSITIONS = 50

export const Weights = Schema.Struct({
  strength: Schema.Struct({
    multiplier: Schema.Struct({
      strong: Weight,
      moderate: Weight,
      weak: Weight,
      guess: Weight,
    }),
  }),
  rating_decay: Schema.Struct({
    /** Years for a Nota's contribution to halve. */
    half_life_years: Schema.Finite.check(Schema.isGreaterThan(0)),
    /** The least a Nota's contribution keeps, from 0 to 1. */
    floor: Weight,
  }),
  path: Schema.Struct({
    /** By content predicate (`director`, `writer`, `series`, `cast`,
     * `genre`, `cinematography`, `producer`, `creator`), in file order. A predicate outside it is not a path. */
    weight: Schema.Record(Schema.String, Weight),
  }),
  /** The cut points of the Nota ruler (#172): a Nota at or above a cut's
   * percentile gets that level, read on the Pessoa's scale (her own Notas
   * from `min_ratings` on, the MovieLens population's below). */
  rating_percentile: Schema.Struct({
    min_ratings: Count,
    strong: Weight,
    moderate: Weight,
    weak: Weight,
    weak_against: Weight,
    moderate_against: Weight,
  }),
  /** `decay`: the i-th strongest contribution weighs decay^(i−1) (#997);
   * `same_link_weight`: what an Evidence through an elo already counted
   * weighs (#1535). */
  utility: Schema.Struct({
    k: Weight,
    decay: Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThan(1)),
    same_link_weight: Weight,
  }),
  catalog: Schema.Struct({ min_votes: Count, min_imdb_rating: Weight }),
  recommendation: Schema.Struct({ size: Count }),
  satisfaction: Schema.Struct({ factor: Weight, window: Count }),
  neighbors: Schema.Struct({
    weight: Weight,
    lift_strong: Weight,
    lift_moderate: Weight,
    lift_weak: Weight,
  }),
  /** The taste neighbours (#174): how many, how many films each must share
   * with the Pessoa, the Evidence's weight, and the band around her median
   * where they say nothing. */
  taste_neighbors: Schema.Struct({
    k: Count,
    min_shared: Count,
    weight: Weight,
    neutral_band: Weight,
  }),
  /** The Calibração da Nota prevista (#210): how many films of no
   * correction the fit is weighed against. */
  prediction_calibration: Schema.Struct({
    pseudo_count: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  /** The confidence of the Nota prevista and its safe score (#1702): `z`
   * standard errors off the prediction, the confidence's `margin` in
   * points of 10, and the spread `prior_raters` neighbours lend it. */
  prediction_confidence: Schema.Struct({
    z: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
    margin: Schema.Finite.check(Schema.isGreaterThan(0)),
    prior_deviation: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
    prior_raters: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  /** The Compatibilidade between Pessoas (#403): the fewest films both
   * rated for a pair to count, and how many films each side lists. */
  compatibility: Schema.Struct({ min_shared: Count, films: Count }),
  /** The Análise do gosto (#404): the fewest films an item needs, how many
   * items of each kind it names and films each item shows, and the films
   * at her median each item is ranked with. */
  taste_analysis: Schema.Struct({
    min_films: Count,
    top: Count,
    max_films: Count,
    prior: Weight,
  }),
  /** The Estatísticas (#610): how many items each most-watched or
   * highest-rated list shows, and the fewest rated films an item needs to
   * be among the highest rated, and how many films each item shows
   * (#615). */
  stats: Schema.Struct({
    top: Count,
    min_films_highest_rated: Count,
    max_films: Count,
    /** "Os 250 de maior nota" (#617, #658): the `top_rated_size` highest
     * IMDb ratings among the films with `top_rated_min_votes` votes. */
    top_rated_min_votes: Count,
    top_rated_size: Count,
  }),
  /** The Aposta (#178): its place (0: none), the lowest mean Nota
   * prevista, 1 to 10, and how many Facts it may have. */
  bet: Schema.Struct({
    position: Count,
    min_predicted: Weight,
    min_predicted_floor: Weight.check(
      Schema.isBetween({ minimum: 1, maximum: 10 }),
    ),
    max_facts: Count,
    prior_successes: Weight.check(Schema.isGreaterThan(0)),
    prior_failures: Weight.check(Schema.isGreaterThan(0)),
    min_success_rate: Weight.check(
      Schema.isBetween({ minimum: 0, maximum: 1 }),
    ),
    max_predicted_increase: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
    stop_failures: Count,
  }),
  /** The Perguntas par a par (#181): how many pairs each Presente is
   * asked in a Session. */
  pairwise: Schema.Struct({ pairs: Count }),
  /** The Clima (#179): the bonus, and how far among the film's own tags
   * (#439) a tag of the Clima may be to back it. */
  mood: Schema.Struct({
    weight: Weight,
    genome_own_tags: Count.check(
      Schema.isBetween({ minimum: 1, maximum: OWN_TAG_POSITIONS }),
    ),
    movielens_own_tags: Count.check(
      Schema.isBetween({ minimum: 1, maximum: OWN_TAG_POSITIONS }),
    ),
  }),
  /** The Climas conhecido and desconhecido (#387): the bonus at the
   * extremes and the votes of the log scale's ends. */
  popularity: Schema.Struct({
    weight: Weight,
    votes_low: Count.check(Schema.isGreaterThan(0)),
    votes_high: Count,
  }),
  group: Schema.Struct({ weight: Weight }),
  people: Schema.Struct({ statement_weight: Weight }),
  constraints: Schema.Struct({ on_demand_reach: Count }),
  /** Só o que temos (#496): the places that ask TMDB where to watch. */
  watch_providers: Schema.Struct({ reach: Count }),
  tag_vetoes: Schema.Struct({ min_relevance: Weight, min_users: Count }),
  /** The Tags do modelo (#390): the confidence that counts for the Clima
   * and the Parecido, the genome relevance it counts as, and the one that
   * removes a film. */
  model_tags: Schema.Struct({
    min_confidence: Weight,
    as_relevance: Weight,
    min_removal: Weight,
  }),
  imdb_rating: Schema.Struct({ weight: Weight }),
  awards: Schema.Struct({
    weight: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  curated_lists: Schema.Struct({
    weight: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  critics: Schema.Struct({
    weight: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  household_list: Schema.Struct({
    weight: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  /** Trocado recente (#522): the window in days, the score lost per
   * Session and how many Sessions count. */
  recent_swaps: Schema.Struct({
    days: Count,
    weight: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
    max_sessions: Count,
  }),
  /** At most `max_films` films by the same director in a Session's list
   * (#1115). */
  director_cap: Schema.Struct({ max_films: Count }),
  /** Época do grupo (#536): the score lost by a film older than the
   * Presentes' floor, the percentile of their years seen that is the floor,
   * how many films it needs and the floor below that. */
  era: Schema.Struct({
    weight: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
    percentile: Weight.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    min_films: Count,
    default_floor: Count,
  }),
  no_sad: Schema.Struct({
    min_users_sad: Count,
    min_users_heavy_theme: Count,
    min_relevance: Weight,
  }),
  similar: Schema.Struct({
    candidates: Count,
    genome_tags: Count,
    genome_tags_considered: Count,
    movielens_tags: Count,
    order_weight: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
    plot_embedding_min_cosine: Weight.check(
      Schema.isBetween({ minimum: 0, maximum: 1 }),
    ),
    /** By similarity source, in file order. */
    weight: Schema.Record(Schema.String, Weight),
  }),
  /** The Listas (#595): the most films one takes. */
  film_lists: Schema.Struct({
    max_films: Count.check(Schema.isGreaterThan(0)),
  }),
})

export type Weights = typeof Weights.Type
