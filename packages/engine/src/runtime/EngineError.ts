// The error a person can see: a code from a closed list and a PT-BR message.
// It replaces the Python `ErroFilmes(codigo, mensagem)` and comes out at the
// edges as `{"error": {"code", "message"}}` (see `Engine.ts`).
//
// One class with a typed `code`, not one class per code: the codes are the
// contract the edges print (once the Python CLI's), and there are fifty of
// them.

import { Schema } from 'effect'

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
  // A film on no Lista do filmes of hers (#564).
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
  // server with no Trakt client id (`source_unavailable`).
  'trakt_user_missing',
  'trakt_private',
  'trakt_not_linked',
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
  // Taking off the Lista do filmes a film an import's watchlist has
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
