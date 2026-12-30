import { Schema, Context, Effect, Layer, Redacted, DateTime } from 'effect'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { parse as parseToml } from 'smol-toml'
import { serviceNames } from '../sources/service-ids.ts'
import { DatabasePool } from '../sqlite/pool.ts'

// The error a person can see: a code from a closed list and a PT-BR message. It replaces the Python
// `ErroFilmes(codigo, mensagem)` and comes out at the edges as `{"error": {"code", "message"}}` (see `Engine.ts`).
//
// One class with a typed `code`, not one class per code: the codes are the contract the edges print (once the
// Python CLI's), and there are fifty of them.

/** Every code the engine can fail with, in English (ADR 0001): the English
 * names of Python's codes (`test/python-names.ts`, frozen), and the codes of
 * what Python never did, which `test/errors.test.ts` lists. */
export const ERROR_CODES = [
  'invalid_usage',
  'invalid_file',
  'missing_file',
  'invalid_data',
  'missing_data',
  'invalid_config',
  'missing_config',
  'invalid_catalog',
  'missing_catalog',
  'missing_database',
  'outdated_database',
  'invalid_versions',
  'missing_versions',
  'update_failed',
  'unknown_person',
  'ambiguous_person',
  'person_exists',
  'owner_exists',
  'unknown_session',
  'closed_session',
  'deleted_session',
  // A Pessoa not among a Session's Presentes (#579), or a public page
  // (#591) that is not there for the viewer: not public, not claimed, or
  // unknown.
  'not_found',
  'unknown_target',
  'unknown_film',
  'ambiguous_film',
  'film_without_imdb',
  'source_unavailable',
  'invalid_sql',
  'read_only',
  'missing_rss',
  'item_not_queued',
  'unknown_import',
  'ambiguous_import',
  'internal',
  // What `person remove` cannot find or tell apart, by what it removes.
  'unknown_stated',
  'ambiguous_stated',
  'unknown_report',
  'ambiguous_report',
  'unknown_veto',
  'ambiguous_veto',
  'unknown_seen',
  'ambiguous_seen',
  'unknown_open_question',
  'ambiguous_open_question',
  // A Casa that is not there, or that the Dono is not in (#485).
  'unknown_household',
  // Over a Conta's write limit or quota (#527).
  'rate_limited',
  'quota_exceeded',
  // The store refuses writes while the cutover runs (#483).
  'maintenance',
  // A Programa pessoal the Dono has not saved (#634).
  'unknown_program',
  // A film on no Lista do Finder of hers (#564).
  'unknown_watchlist',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

/** Why, finer than the code, where a screen tells the cases apart: the app
 * reads it, never the PT-BR message. Only creating a Pessoa, giving or taking
 * her access, taking her out, reading her Trakt, editing her items,
 * changing a Session someone was not at, joining one by its link and a
 * Voto after Hoje é este, a nomination, managing a Casa, closing a Perfil
 * not her own, a Lista too long, a Seguir, a Curtida, a Comentário público
 * and Moderação have them. */
const ERROR_REASONS = [
  'anime_json',
  'anime_scale',
  'anime_xml',
  'anime_gzip',
  'anime_large',
  'anime_entities',
  'anime_empty',
  'anime_manga',
  'profile_locked',
  'stale_revisions',
  'invalid_progress',
  // It takes her own sign-in, and someone else opened her profile (#3676,
  // `invalid_usage`).
  'borrowed_profile',
  // The Casa's password changed since this browser entered with it (#3373,
  // `invalid_usage`): it is out of the Casa.
  'household_access_ended',
  // A Pessoa with that slug exists (`person_exists`).
  'slug_taken',
  // The slug, the name or an alias already finds another Pessoa
  // (`person_exists`).
  'name_taken',
  // The rest are `invalid_usage`.
  'invalid_slug',
  // "dono" finds the Dono.
  'reserved_name',
  'email_required',
  'invalid_email',
  'email_not_owner',
  'email_taken',
  // Giving access to a Pessoa that is a Dono already (`invalid_usage`).
  'already_owner',
  // A child's birth year (#1116): on a Dono, or a year that is no age of
  // 0 to 17 today (`invalid_usage`).
  'owner_child',
  'birth_year',
  // The logged-in Dono taking her own access away (`invalid_usage`).
  'own_access',
  // Reading a Pessoa's Trakt (#269): no Trakt user by that name
  // (`invalid_usage`), a profile Trakt keeps private (`source_unavailable`),
  // a Pessoa with neither a connection nor a username (`invalid_usage`), a
  // server with no Trakt client id (`source_unavailable`), an account that
  // lost too much of her list at once, which waits for her answer
  // (`trakt_stopped`, #4232, `source_unavailable`).
  'trakt_user_missing',
  'trakt_private',
  'trakt_not_linked',
  'trakt_stopped',
  // Trakt gave part of a list, so nothing was sent on it (#4779).
  'trakt_partial',
  // Não vi (#2029, `invalid_usage`): a Já visto of the film came from an
  // import or a Sessão, not hers to delete from the film page.
  'seen_elsewhere',
  // A Casa the admins did not let play (#2610, `invalid_usage`).
  'playback_off',
  // Who plays has not accepted the Termos de reprodução in force (#2611,
  // `invalid_usage`).
  'playback_terms',
  // Its "Desfazer" (`invalid_usage`): nothing of the film is held, or its due
  // time passed.
  'undo_expired',
  'trakt_off',
  // Taking a Pessoa out (#273, `invalid_usage`): she is a Dono, an import
  // holds her history, or a Session lists her.
  'is_owner',
  'has_imports',
  'in_session',
  // An edit (#330) that would make the item equal to another of her file
  // (`invalid_usage`).
  'duplicate_item',
  // Deleting or editing a Session by someone who is no Dono among its
  // Presentes (map #369, `invalid_usage`).
  'not_attending',
  // A Voto on a Session whose film a Dono already confirmed (Hoje é este,
  // #398; `closed_session`).
  'votes_closed',
  // Reopening the Votos of a Session with no film of tonight (#1511,
  // `invalid_usage`).
  'votes_open',
  // Desfazer on a swipe card that is no saved não (#1586, `invalid_usage`).
  'not_a_no',
  // A guest joining by the Link da Sessão (#399, `invalid_usage`): no
  // name, a name too long, and an import by someone who is no guest of the
  // open Session.
  // A Programa pessoal (#634) without a name or with one too long takes
  // the first two as well.
  'name_required',
  'name_too_long',
  'not_guest',
  // A Programa pessoal (#634, `invalid_usage`): a name some other Programa
  // she sees has (folded), and one with neither Clima nor Restrição.
  'program_name_taken',
  'empty_program',
  // Taking off the Lista do Finder a film an import's watchlist has
  // (#564, `invalid_usage`): it is removed at that service.
  'imported_watchlist',
  // A nomination (#506, `invalid_usage`) that a Veto, a Restrição or the
  // IMDb minimum keeps out; the message says which.
  'nomination_refused',
  // A Casa (#485, `invalid_usage`): managed by a Pessoa who is no Dono,
  // taking out someone who is not in it, or its last Dono member.
  'not_owner',
  'not_member',
  'last_owner',
  // A Casa's Serviços (#494, `invalid_usage`): a provider id that is no
  // streaming service of Brazil on TMDB's list.
  'unknown_service',
  // More than 4 Favoritos (#660, `invalid_usage`).
  'too_many_favorites',
  // A Conta opening or closing a Perfil that is not her own (#591,
  // `invalid_usage`).
  'not_self',
  // A Lista over `[film_lists] max_films` (#595, `invalid_usage`).
  'too_many_films',
  // Seguir (#597, `invalid_usage`): her own Perfil, or with no Conta.
  'self_follow',
  'no_account',
  // Convite de amizade (#3201, `invalid_usage`): a child; a Perfil that is
  // closed, or that an admin hid; a link that no longer works for her, which
  // never says why.
  'child',
  'profile_closed',
  'profile_hidden',
  'invite_closed',
  // Curtidas and Comentários públicos (#601, `invalid_usage`): a target of
  // no kind they take, a heart on her own item, a comment with no text or
  // over `COMMENT_MAX`.
  'invalid_target',
  'self_heart',
  // Which quota of the Conta a write met (#527, `quota_exceeded`): the
  // Pessoas she keeps, her open Sessions, the imports of the day.
  'people_quota',
  'sessions_quota',
  'imports_quota',
  // Deleting one's Conta (#606, `invalid_usage`): the handle typed does
  // not match, or the store keeps every write in git history.
  'wrong_handle',
  'git_store',
  // The sign-up step (#2534, `invalid_usage`): she did not declare she is
  // 18 or older, or did not accept the Termos in force.
  'adult_required',
  'terms_required',
  'visibility_required',
  // Moderação (#603, `invalid_usage`): blocking or reporting herself, a
  // Conta that is no admin, a target of no known kind, a reason not in the
  // list, "other" with no text, a text too long.
  'self_block',
  'self_flag',
  'not_admin',
  'invalid_reason',
  'text_required',
  'text_too_long',
  // Restaurar de um pacote (#642, `invalid_usage`): a file that is no
  // package of "Baixar meus dados", and one of a version it cannot read.
  'not_my_data',
  'unknown_version',
  // A Retrospectiva of a year not offered yet (#927, `invalid_usage`): the
  // current one before December 1st, or a year to come.
  'not_offered',
  // The Casa's OpenSubtitles login (#1956, `invalid_usage`): empty or too
  // long, refused by OpenSubtitles, or OpenSubtitles could not be asked.
  'opensubtitles_login',
  'opensubtitles_refused',
  'opensubtitles_unavailable',
  // The Casa's debrid key (#2134, `invalid_usage`): refused by its
  // service, or the service could not be asked.
  'debrid_refused',
  'debrid_unavailable',
  // The Casa's DeepL key (#2133, `invalid_usage`): refused by DeepL's Free
  // API, or DeepL could not be asked.
  'deepl_refused',
  'deepl_unavailable',
  // The Pedido da Chave do Finder (#4022, `invalid_usage`): the Casa has a key
  // already, or another admin answered the request first.
  'key_not_needed',
  'key_request_answered',
] as const

export type ErrorReason = (typeof ERROR_REASONS)[number]

export class EngineError extends Schema.TaggedError<
  EngineError,
  { readonly brand: unique symbol }
>()('EngineError', {
  code: Schema.Literals(ERROR_CODES),
  /** PT-BR, shown as is. */
  message: Schema.String,
  reason: Schema.optionalKey(Schema.Literals(ERROR_REASONS)),
  /** The seconds until another try is taken (#3675): only on a PIN. */
  retryAfter: Schema.optionalKey(Schema.Finite),
}) {}

/** Shorthand for `new EngineError({ code, message, reason })`. */
export const engineError = (
  code: ErrorCode,
  message: string,
  reason?: ErrorReason,
): EngineError =>
  new EngineError(
    reason === undefined ? { code, message } : { code, message, reason },
  )

// `weights.toml`, the numbers `avaliar` calibrates (Python's weights file, with the English keys of ADR 0002). The
// Força rules are not here: they are fixed in code.
//
// A table whose keys are data (`path.weight`, by predicate) is a `Record`, so it keeps the file's key order: the
// content path walks it in that order, and the order of the Evidence follows (risk R8 of #76).

const Weight = Schema.Finite
const Count = Schema.Int

/** How many of each film's own tags the rebuild keeps in
 * `posicoes_das_tags`: the most `[mood] genome_own_tags` and
 * `movielens_own_tags` can ask for (#439). */
export const OWN_TAG_POSITIONS = 50

const Weights = Schema.Struct({
  title_search: Schema.Struct({
    years_per_tenfold_votes: Schema.Finite.check(Schema.isGreaterThan(0)),
  }),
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
    /** By content predicate (`series`, `cast`), in file order. A predicate outside it is not a path (#3823). */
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
  /** The show premieres that join the Catálogo with no service in Brazil
   * (#4082): the first `popular` of the window. */
  show_premieres: Schema.Struct({ popular: Count }),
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
  /** The most the sources' cache file has in use on the live server (#5525). */
  source_cache: Schema.Struct({
    max_mb: Count.check(Schema.isGreaterThan(0)),
  }),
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
    country_weight: Weight.check(Schema.isGreaterThanOrEqualTo(0)),
    plot_embedding_min_cosine: Weight.check(
      Schema.isBetween({ minimum: 0, maximum: 1 }),
    ),
    /** By similarity source, in file order. */
    weight: Schema.Record(Schema.String, Weight),
  }),
  /** The Parecidos of a title in rows by theme (#3842): the fewest titles of
   * a row, the most it shows, the most rows, and from what share of titles in
   * common, of all in either, two rows are one. */
  similar_themes: Schema.Struct({
    min_relevance: Weight.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    min_titles: Count.check(Schema.isGreaterThan(0)),
    titles: Count.check(Schema.isGreaterThan(0)),
    rows: Count,
    same_titles: Weight.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    combined_rows: Count,
    combined_min_users: Count,
    combined_min_users_share: Weight.check(
      Schema.isBetween({ minimum: 0, maximum: 1 }),
    ),
    combined_well_tagged: Count,
    combined_narrows: Weight.check(
      Schema.isBetween({ minimum: 0, maximum: 1 }),
    ),
    combined_theme_rows: Count,
    combined_same_titles: Weight.check(
      Schema.isBetween({ minimum: 0, maximum: 1 }),
    ),
  }),
  /** The Listas (#595): the most films one takes. */
  film_lists: Schema.Struct({
    max_films: Count.check(Schema.isGreaterThan(0)),
  }),
})

type Weights = typeof Weights.Type
export { Weights }

/** The weights the measuring of a seed ranking reads. */
export type SeedRankingWeights = Pick<
  Weights,
  'catalog' | 'similar' | 'model_tags'
>

// Where the engine reads and writes, and its config, built once per process from the environment variables. The
// variables keep the Portuguese names the Python engine gave them (`FILMES_*`), which the deploy and the machines
// already set; the config is read from English TOML (ADR 0002) in the folder `FILMES_CONFIG` names.
//
//     FILMES_CONFIG      the config folder: weights.toml, moods.toml... (required)
//     FILMES_PESOS       another weights file (default: <config>/weights.toml)
//     FILMES_LOCAL       another local.toml (default: <config>/local.toml)
//     FILMES_HOJE        today's date (YYYY-MM-DD), for tests
//     FILMES_DADOS       filmes-dados (People, Sessions)      [paths] data
//     FILMES_CATALOGO    the pinned dumps and CSV tables      [paths] catalog
//     FILMES_VERSOES     the dumps' manifest                  [paths] versions
//     FILMES_BANCO       the derived SQLite                   [paths] database
//     FILMES_CACHE       the on-demand sources' cache         [paths] cache
//     FILMES_GRAVACOES   recorded source answers, not the net [paths] recordings
//     FILMES_AVALIACOES  `avaliar`'s reports                  [paths] evaluations
//     FILMES_OMDB_CHAVE  FILMES_DDD_CHAVE  FILMES_TMDB_CHAVE
//     FILMES_GUARDIAN_CHAVE  the on-demand sources' API keys (environment
//                        only, never local.toml)
//     FILMES_DEBRID_CHAVE the encryption key for Casa debrid credentials
//     FILMES_DATA_REMOTE   where `DataStore` pushes filmes-dados (a git URL)
//     FILMES_DATA_KEY      the deploy key's file for that push (a path; the
//                          key itself is never read here)
//     FILMES_DATA_STORE    where `DataStore` keeps the user data: `git`
//                          (filmes-dados, the default) or `sqlite` (#465)
//     FILMES_USERS_DB      users.sqlite, for the sqlite store  [paths] users
//                          (default: <database stem>-users.sqlite beside it)
//     FILMES_REPORTS_DB    the failure reports, 30 days of them, out of
//                          the backup and the export      [paths] reports
//                          (default: <database stem>-reports.sqlite beside it)
//     FILMES_SPEED_DB      how fast the site's pages are, 30 days of counts,
//                          out of them too                  [paths] speed
//                          (default: <database stem>-speed.sqlite beside it)
//     FILMES_BACKUPS       the nightly `VACUUM INTO` copies of users.sqlite
//                          (#480); set, with the sqlite store, the nightly
//                          backup and export run      [paths] backups
//     FILMES_MAINTENANCE   `1`: every store write is refused with
//                          `maintenance`, reads go on (the cutover, #483)
//     FILMES_SQLITE_MMAP_MB  how much of the derived SQLite each connection
//                          maps into memory, in MB (default 256; 0 turns it
//                          off). The VPS has less RAM than the file (#889)
//     FILMES_RESULT_CACHE_MB  how much memory the cache of heavy read
//                          results may take, in MB (default 32; 0 turns it
//                          off; #890)
//     FILMES_ENGINE_CODE   what tells this engine's code and config from
//                          another's (the deploy's image sets it). Set, what
//                          holds across a restart or a deploy
//                          is kept under it (`restart-store.ts`, #1800);
//                          unset, nothing is
//     FILMES_RANKING_CODE  the same for the seed rankings alone, which few
//                          changes of the engine touch
//                          (`frontend/scripts/ranking-code.ts`, #3429);
//                          unset, they are kept under FILMES_ENGINE_CODE
//
// The last eleven came after the Python engine (which never committed), so they are named in English like the app's
// `FILMES_DATABASE`. Environment only, never local.toml: only the VPS pushes (ADR 0005).
//
// A variable wins over `[paths]` in local.toml. An empty variable counts as unset, as in Python.

/** The derived database's default `mmap_size`, in MB: moderate, as the
 * VPS has 3.9 GB of RAM for a database larger than that (#889). */
const DEFAULT_MMAP_MB = 256

/** The default bound of `ResultCache`, in MB: small, beside the database's
 * map on a VPS of 3.9 GB (#890). */
const DEFAULT_RESULT_CACHE_MB = 32

/** The environment variables, as `process.env` gives them. */
export type Vars = Readonly<Record<string, string | undefined>>

const PATH_VARIABLES = {
  data: 'FILMES_DADOS',
  catalog: 'FILMES_CATALOGO',
  versions: 'FILMES_VERSOES',
  database: 'FILMES_BANCO',
  cache: 'FILMES_CACHE',
  recordings: 'FILMES_GRAVACOES',
  evaluations: 'FILMES_AVALIACOES',
  users: 'FILMES_USERS_DB',
  reports: 'FILMES_REPORTS_DB',
  speed: 'FILMES_SPEED_DB',
  backups: 'FILMES_BACKUPS',
} as const

/** Where `DataStore` keeps the user data (`FILMES_DATA_STORE`). */
type DataStoreKind = 'git' | 'sqlite'

export type PathName = keyof typeof PATH_VARIABLES

/** The variables with the on-demand sources' API keys. */
export const SOURCE_KEY_VARIABLES = [
  'FILMES_OMDB_CHAVE',
  'FILMES_DDD_CHAVE',
  'FILMES_TMDB_CHAVE',
  'FILMES_ANNICT_CHAVE',
  'FILMES_GUARDIAN_CHAVE',
] as const

export type SourceKeyVariable = (typeof SOURCE_KEY_VARIABLES)[number]

/** The config files besides `weights.toml` and `local.toml`, by the stem of
 * their English name. */
export type ConfigName =
  | 'awards'
  | 'curated_lists'
  | 'film_groups'
  | 'moods'
  | 'group_alone'
  | 'sadness'
  | 'tag_vetoes'
  | 'request_reading'
  | 'presets'
  | 'tag_labels'
  | 'tag_groups'
  | 'genre_labels'
  | 'limits'
  | 'panel'
  | 'content_notes'
  | 'popular_tags'
  | 'theme_rows'
  | 'official_languages'
  | 'origins'
  | 'other_releases'
  | 'anime_ids'
  | 'anime_filler'
  | 'saga_labels'

const LocalToml = Schema.Struct({
  paths: Schema.optionalKey(
    Schema.Struct({
      data: Schema.optionalKey(Schema.String),
      catalog: Schema.optionalKey(Schema.String),
      versions: Schema.optionalKey(Schema.String),
      database: Schema.optionalKey(Schema.String),
      cache: Schema.optionalKey(Schema.String),
      recordings: Schema.optionalKey(Schema.String),
      evaluations: Schema.optionalKey(Schema.String),
      users: Schema.optionalKey(Schema.String),
      reports: Schema.optionalKey(Schema.String),
      speed: Schema.optionalKey(Schema.String),
      backups: Schema.optionalKey(Schema.String),
    }),
  ),
})

/** Reads a TOML config file: a missing file is `missing_config`, a broken
 * one `invalid_config`, with the messages of Python's `ler_toml`. */
const readToml = (path: string): Effect.Effect<unknown, EngineError> =>
  Effect.suspend(() => {
    if (!existsSync(path))
      return Effect.fail(
        engineError(
          'missing_config',
          `arquivo de config não encontrado: ${path}`,
        ),
      )
    return Effect.try({
      try: (): unknown => parseToml(readFileSync(path, 'utf8')),
      catch: (error) =>
        engineError('invalid_config', `${path}: ${String(error)}`),
    })
  })

/** Reads a TOML config file and decodes it; a file that does not fit the
 * schema is `invalid_config`. */
const readConfigFile = <S extends Schema.ConstraintDecoder<unknown>>(
  path: string,
  schema: S,
): Effect.Effect<S['Type'], EngineError> =>
  readToml(path).pipe(
    Effect.flatMap((parsed) =>
      Schema.decodeUnknownEffect(schema)(parsed).pipe(
        Effect.mapError((error) =>
          engineError('invalid_config', `${path}: ${error.message}`),
        ),
      ),
    ),
  )

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** `FILMES_HOJE`, checked: a real calendar date or `invalid_config`. */
const checkToday = (value: string): Effect.Effect<string, EngineError> => {
  const match = ISO_DATE.exec(value)
  const date = match
    ? new Date(
        Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
      )
    : undefined
  return date &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(value)
    ? Effect.succeed(value)
    : Effect.fail(
        engineError('invalid_config', `FILMES_HOJE inválido: '${value}'`),
      )
}

export interface EnvironmentShape {
  /** The connections to users.sqlite, the failure reports and the pages'
   * speed. */
  readonly usersPool: DatabasePool
  /** The config folder (`FILMES_CONFIG`). */
  readonly config: string
  /** Every path that is set, absolute or as given. `cache`, `users`,
   * `reports` and `speed` default to `<database stem>-cache.sqlite`,
   * `-users.sqlite`, `-reports.sqlite` and `-speed.sqlite` beside the
   * database. */
  readonly paths: Readonly<Partial<Record<PathName, string>>>
  /** `weights.toml`, decoded. */
  readonly weights: Weights
  /** The on-demand sources' API keys that are set. */
  /** FILMES_ANIMETHEMES=off skips even cached songs on title pages. */
  readonly animeThemes: boolean
  readonly animeClients: {
    mal: Redacted.Redacted<string> | undefined
    simkl: Redacted.Redacted<string> | undefined
  }
  readonly sourceKeys: Readonly<
    Partial<Record<SourceKeyVariable, Redacted.Redacted<string>>>
  >
  /** The key that encrypts Casa debrid credentials in users.sqlite. */
  readonly debridKey: Redacted.Redacted<string> | undefined
  /** `FILMES_DATA_REMOTE`: where filmes-dados is pushed. Unset, nothing is
   * pushed (tests and local runs). */
  readonly dataRemote: string | undefined
  /** `FILMES_DATA_KEY`: the path of the deploy key that pushes. Redacted so
   * a log or an error never shows it. */
  readonly dataKey: Redacted.Redacted<string> | undefined
  /** `FILMES_DATA_STORE`: `git` unless it says `sqlite`. */
  readonly dataStore: DataStoreKind
  /** `FILMES_MAINTENANCE=1`: the store refuses every write (#483). */
  readonly maintenance: boolean
  /** `FILMES_SQLITE_MMAP_MB` in bytes: the `mmap_size` of each connection
   * to the derived database (#889). */
  readonly sqliteMmapBytes: number
  /** `FILMES_RESULT_CACHE_MB` in bytes: the bound of `ResultCache` (#890);
   * 0 turns it off. */
  readonly resultCacheBytes: number
  /** `FILMES_HOJE` when set. Code asks `Run` (or `Today`) for today, never
   * this. */
  readonly fixedToday: string | undefined
  /** `FILMES_ENGINE_CODE`: what tells this engine's code and config from
   * another's, or undefined in a checkout (dev, tests), where nothing is
   * kept across a restart. */
  readonly code: string | undefined
  /** `FILMES_RANKING_CODE`: what tells the code that measures the seed
   * rankings from another's; `code` when unset. */
  readonly rankingCode: string | undefined
  /** A path that must be set: `missing_config` names the variable and the
   * `local.toml` key that set it. */
  readonly path: (name: PathName) => Effect.Effect<string, EngineError>
  /** Reads `<config>/<name>.toml` and decodes it with `schema`. */
  readonly readConfig: <S extends Schema.ConstraintDecoder<unknown>>(
    name: ConfigName,
    schema: S,
  ) => Effect.Effect<S['Type'], EngineError>
}

export class Environment extends Context.Service<
  Environment,
  EnvironmentShape
>()('@filmes/engine/runtime/Environment') {
  /** The environment of a process, from its variables. Fails when the config
   * folder, the weights or `FILMES_HOJE` are missing or broken: nothing in
   * the engine works without them. */
  static readonly layerFrom = (
    vars: Vars,
  ): Layer.Layer<Environment, EngineError> =>
    Layer.effect(Environment, makeEnvironment(vars))
}

/** The variables, with an empty one read as unset, as in Python. */
type Getter = (name: string) => string | undefined

/** Every path that is set: the variable, then `[paths]` in local.toml, then
 * the default; `cache` defaults to beside the database. */
const resolvePaths = (
  get: Getter,
  config: string,
  local: Partial<Record<PathName, string>>,
): Partial<Record<PathName, string>> => {
  const storage = join(
    get('XDG_DATA_HOME') ?? join(get('HOME') ?? homedir(), '.local', 'share'),
    'filmes',
  )
  const defaults: Partial<Record<PathName, string>> = {
    catalog: join(storage, 'catalogo'),
    versions: join(config, 'catalog-versions.json'),
    database: join(storage, 'filmes.sqlite'),
  }
  const paths: Partial<Record<PathName, string>> = {}
  for (const name of Object.keys(PATH_VARIABLES) as PathName[]) {
    const value = get(PATH_VARIABLES[name]) ?? local[name] ?? defaults[name]
    if (value !== undefined) paths[name] = value
  }
  if (paths.database !== undefined) {
    const database = paths.database
    const stem = basename(database, extname(database))
    paths.cache ??= join(dirname(database), `${stem}-cache.sqlite`)
    paths.users ??= join(dirname(database), `${stem}-users.sqlite`)
    paths.reports ??= join(dirname(database), `${stem}-reports.sqlite`)
    paths.speed ??= join(dirname(database), `${stem}-speed.sqlite`)
  }
  return paths
}

const readSourceKeys = (
  get: Getter,
): Partial<Record<SourceKeyVariable, Redacted.Redacted<string>>> => {
  const sourceKeys: Partial<
    Record<SourceKeyVariable, Redacted.Redacted<string>>
  > = {}
  for (const name of SOURCE_KEY_VARIABLES) {
    const value = get(name)
    if (value !== undefined) sourceKeys[name] = Redacted.make(value)
  }
  return sourceKeys
}

const pathIn =
  (paths: Partial<Record<PathName, string>>) =>
  (name: PathName): Effect.Effect<string, EngineError> => {
    const value = paths[name]
    return value === undefined
      ? Effect.fail(
          engineError(
            'missing_config',
            `caminho '${name}' não configurado: defina ${PATH_VARIABLES[name]} ou [paths] ${name} em config/local.toml`,
          ),
        )
      : Effect.succeed(value)
  }

const makeConfigReader = (config: string) => {
  const configCache = new WeakMap<
    object,
    Map<ConfigName, { readonly stamp: string; readonly value: unknown }>
  >()
  return <S extends Schema.ConstraintDecoder<unknown>>(
    name: ConfigName,
    schema: S,
  ): Effect.Effect<S['Type'], EngineError> =>
    Effect.suspend(() => {
      const path = join(config, `${name}.toml`)
      const stat = statSync(path, { throwIfNoEntry: false })
      if (stat === undefined)
        return Effect.fail(
          engineError(
            'missing_config',
            `arquivo de config não encontrado: ${path}`,
          ),
        )
      const stamp = `${stat.mtimeMs}:${stat.size}`
      let byName = configCache.get(schema)
      const cached = byName?.get(name)
      if (cached !== undefined && cached.stamp === stamp)
        return Effect.succeed(cached.value as S['Type'])
      return readConfigFile(path, schema).pipe(
        Effect.tap((value) =>
          Effect.sync(() => {
            if (byName === undefined) {
              byName = new Map()
              configCache.set(schema, byName)
            }
            byName.set(name, { stamp, value })
          }),
        ),
      )
    })
}

const parseRuntimeOptions = Effect.fnUntraced(function* (get: Getter) {
  const dataStore = get('FILMES_DATA_STORE') ?? 'git'
  if (dataStore !== 'git' && dataStore !== 'sqlite')
    return yield* engineError(
      'invalid_config',
      `FILMES_DATA_STORE inválido: '${dataStore}' (git ou sqlite)`,
    )
  const maintenance = get('FILMES_MAINTENANCE') ?? '0'
  if (maintenance !== '0' && maintenance !== '1')
    return yield* engineError(
      'invalid_config',
      `FILMES_MAINTENANCE inválido: '${maintenance}' (0 ou 1)`,
    )
  const mmap = get('FILMES_SQLITE_MMAP_MB') ?? String(DEFAULT_MMAP_MB)
  if (!/^\d{1,6}$/u.test(mmap))
    return yield* engineError(
      'invalid_config',
      `FILMES_SQLITE_MMAP_MB inválido: '${mmap}' (um número de MB)`,
    )
  const resultCache =
    get('FILMES_RESULT_CACHE_MB') ?? String(DEFAULT_RESULT_CACHE_MB)
  if (!/^\d{1,5}$/u.test(resultCache))
    return yield* engineError(
      'invalid_config',
      `FILMES_RESULT_CACHE_MB inválido: '${resultCache}' (um número de MB)`,
    )
  const pinned = get('FILMES_HOJE')
  return {
    dataStore: dataStore as 'git' | 'sqlite',
    maintenance: maintenance === '1',
    sqliteMmapBytes: Number(mmap) * 1024 * 1024,
    resultCacheBytes: Number(resultCache) * 1024 * 1024,
    fixedToday: pinned === undefined ? undefined : yield* checkToday(pinned),
    code: get('FILMES_ENGINE_CODE'),
    rankingCode: get('FILMES_RANKING_CODE') ?? get('FILMES_ENGINE_CODE'),
  }
})

const makeEnvironment = Effect.fnUntraced(function* (vars: Vars) {
  const get: Getter = (name) => vars[name] || undefined

  const config = get('FILMES_CONFIG')
  if (config === undefined)
    return yield* engineError(
      'missing_config',
      'pasta de config não configurada: defina FILMES_CONFIG (a pasta com weights.toml)',
    )

  const localFile = get('FILMES_LOCAL') ?? join(config, 'local.toml')
  const local = existsSync(localFile)
    ? ((yield* readConfigFile(localFile, LocalToml)).paths ?? {})
    : {}
  const paths = resolvePaths(get, config, local)
  const weights = yield* readConfigFile(
    get('FILMES_PESOS') ?? join(config, 'weights.toml'),
    Weights,
  )
  const options = yield* parseRuntimeOptions(get)
  const dataKey = get('FILMES_DATA_KEY')
  const usersPool = new DatabasePool()
  yield* Effect.addFinalizer(() => Effect.sync(() => usersPool.close()))
  const off = serviceNames(get('FILMES_CONNECTIONS_OFF'))
  const client = (service: string, variable: string) => {
    const id = get(variable)
    return id && !off.includes(service) ? Redacted.make(id) : undefined
  }
  return Environment.of({
    animeClients: {
      mal: client('myanimelist', 'FILMES_MAL_CLIENT_ID'),
      simkl: client('simkl', 'FILMES_SIMKL_CLIENT_ID'),
    },
    usersPool,
    config,
    paths,
    weights,
    sourceKeys: readSourceKeys(get),
    animeThemes: get('FILMES_ANIMETHEMES') !== 'off',
    debridKey:
      get('FILMES_DEBRID_CHAVE') === undefined
        ? undefined
        : Redacted.make(get('FILMES_DEBRID_CHAVE') as string),
    dataRemote: get('FILMES_DATA_REMOTE'),
    dataKey: dataKey === undefined ? undefined : Redacted.make(dataKey),
    ...options,
    path: pathIn(paths),
    readConfig: makeConfigReader(config),
  })
})

/** Where this machine keeps the derived SQLite, the pinned dumps, their
 * manifest and the sources' cache, for `pnpm db:pull` and `pnpm
 * catalog:store`. */
export const localPaths = Effect.gen(function* () {
  const { path } = yield* Environment
  return yield* Effect.all({
    database: path('database'),
    catalog: path('catalog'),
    versions: path('versions'),
    cache: path('cache'),
  })
})

// Today's date, the engine's clock. `FILMES_HOJE` pins it (tests); otherwise it is the date in America/Sao_Paulo,
// from Effect's `Clock`, so a `TestClock` moves it. Python's `date.today()` was the host's local date, which was BRT
// where the database was built but UTC in a container (risk R9 of #76): the zone is fixed here instead.
//
// Named `Today` and not `Clock` so it never shadows Effect's `Clock`.

export const TIME_ZONE = 'America/Sao_Paulo'

/** The day of an instant there, as `YYYY-MM-DD`. */
export const dayThere = (instant: DateTime.DateTime.Input): string =>
  DateTime.formatIsoDate(
    DateTime.setZoneNamedUnsafe(DateTime.makeUnsafe(instant), TIME_ZONE),
  )

export class Today extends Context.Service<
  Today,
  {
    /** Today as `YYYY-MM-DD`. Asked anew each time: a long-lived server
     * crosses midnight. Inside a request, use `Run.today`, fixed when the
     * request starts. */
    readonly date: Effect.Effect<string>
  }
>()('@filmes/engine/runtime/Today') {
  static readonly layer: Layer.Layer<Today, never, Environment> = Layer.effect(
    Today,
    Effect.gen(function* () {
      const { fixedToday } = yield* Environment
      const date =
        fixedToday === undefined
          ? Effect.map(DateTime.now, dayThere)
          : Effect.succeed(fixedToday)
      return Today.of({ date })
    }),
  )
}
