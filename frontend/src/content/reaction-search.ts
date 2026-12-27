import { within } from './form-fields'

// A page with Curtidas and Comentários públicos: what it reads from its query. The route's `validateSearch` reads this, so it loads on every page
// (docs/agents/frontend.md): keep forms, their parsers and server functions out of here.

/** A comment's id: the day it was written and a number. */
export const isCommentId = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}-\d+$/.test(value)

export const isEpisodeTarget = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^episode:tt\d{1,15}(?:\.\d{1,9}\.\d{1,9})?$/u.test(value)

/** What `?reacao=` says: what went through, or why not. */
const REACTION_ANSWERS = [
  'comentado',
  'editado',
  'apagado',
  // The text is empty or over 2.000 letters.
  'pedido',
  // The item or the comment is gone, private now, or out of her sight.
  'alvo',
  // A Dono from before the sign-up, with no Conta of her own.
  'conta',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix.
  'falha',
] as const

export type ReactionAnswer = (typeof REACTION_ANSWERS)[number]

export const isReactionAnswer = within(REACTION_ANSWERS)

/** `?comentario=`, the comment whose edit form is open. */
export const commentParam = (value: unknown): string | undefined =>
  isCommentId(value) ? value : undefined
