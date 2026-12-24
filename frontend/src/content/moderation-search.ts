import { within } from './form-fields'

// A page with a Moderação form: what it reads from its query. The route's `validateSearch` reads this, so it loads on every page
// (AGENTS.md, "Peso do JavaScript"): keep forms, their parsers and server functions out of here.

/** What a form did. */
const MODERATION_NOTICES = [
  'denunciado',
  'bloqueado',
  'desbloqueado',
  'ocultado',
  'mantido',
  'perfil-ocultado',
  'item-ocultado',
] as const

export type ModerationNotice = (typeof MODERATION_NOTICES)[number]

const isModerationNotice = within(MODERATION_NOTICES)

/** Why a form did nothing: a request the page never sends, a reason "outro" without a text, a target gone or no longer seen,
 * and the engine's failures (`form-post.ts`). */
const MODERATION_REFUSALS = [
  'pedido',
  'texto',
  'sumiu',
  'indisponivel',
  'falha',
] as const

export type ModerationRefusal = (typeof MODERATION_REFUSALS)[number]

const isModerationRefusal = within(MODERATION_REFUSALS)

/** The page's notice or refusal, from its query. */
export const moderationSearch = (search: Record<string, unknown>) => ({
  moderacao: isModerationNotice(search.moderacao)
    ? search.moderacao
    : undefined,
  'moderacao-erro': isModerationRefusal(search['moderacao-erro'])
    ? search['moderacao-erro']
    : undefined,
})
