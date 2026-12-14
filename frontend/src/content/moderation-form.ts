import type { ModerationActionInput } from '#/content/social-inputs'
// The Moderação forms (#604, map #459) and what a page says after one:
// `?moderacao=<notice>` or `?moderacao-erro=<refusal>`. The Denunciar and
// Bloquear of a Perfil, the Denunciar of a Comentário público and an
// admin's Ocultar of it (#602), the Desbloquear of Meu gosto and the
// admins' answers to a Denúncia all post to `/moderacao/acao`, which goes
// back to the page in `voltar`. Client-safe: the pages and the form route use it.

import type { FlagReason } from '@filmes/engine'
import { oneOf, within } from './form-fields'

/** Where every Moderação form posts. */
export const MODERATION_ACTION = '/moderacao/acao'

/** Bloqueados, under Amigos (#993): where a Bloquear and a Desbloquear
 * land, since the Perfil she blocked is gone for her. */
export const BLOCKED_PATH = '/amigos/bloqueados'

/** A public Perfil's address (#594). */
export const profilePath = (handle: string) =>
  `/u/${encodeURIComponent(handle)}`

/** The reasons of a Denúncia, in the dialog's order: the engine's
 * `FLAG_REASONS` (a test checks they match), here for the browser. */
export const FLAG_REASONS = [
  'spam',
  'harassment',
  'hate',
  'sexual',
  'spoiler',
  'other',
] as const satisfies readonly FlagReason[]

/** Each reason as the dialog, the queue and the notice of an Oculto say
 * it. */
export const FLAG_REASON_LABELS: Readonly<Record<FlagReason, string>> = {
  spam: 'Spam',
  harassment: 'Assédio',
  hate: 'Discurso de ódio',
  sexual: 'Conteúdo sexual',
  spoiler: 'Spoiler sem aviso',
  other: 'Outro',
}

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

/** Why a form did nothing: a request the page never sends, a reason
 * "outro" without a text, a target gone or no longer seen, and the
 * engine's failures (`form-post.ts`). */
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

/** A form's request. */
export type ModerationAction =
  | { kind: 'flag'; target: string; reason: FlagReason; text?: string }
  | { kind: 'block' | 'unblock'; handle: string }
  | { kind: 'hide' | 'dismiss' | 'profile-hide'; id: string }
  | { kind: 'hide-target'; target: string; reason: FlagReason }

const TARGET = /^[a-z]+:[^\s/]+$/
const HANDLE = /^[a-z0-9-]+$/
const FLAG_ID = /^[0-9]+$/

const matching = (value: string | undefined, pattern: RegExp) =>
  value !== undefined && pattern.test(value) ? value : undefined

type Parse = (form: ModerationActionInput) => ModerationAction | undefined

/** A target and a reason: a Denúncia, or an admin's Ocultar of an item. */
const aboutTarget = (form: ModerationActionInput) => {
  const target = matching(form.target?.trim() || undefined, TARGET)
  const reason = oneOf(FLAG_REASONS, form.reason?.trim() || undefined)
  return target === undefined || reason === undefined
    ? undefined
    : { target, reason }
}

const onProfile =
  (kind: 'block' | 'unblock'): Parse =>
  (form) => {
    const handle = matching(form.profile?.trim() || undefined, HANDLE)
    return handle === undefined ? undefined : { kind, handle }
  }

const onFlag =
  (kind: 'hide' | 'dismiss' | 'profile-hide'): Parse =>
  (form) => {
    const id = matching(form.report?.trim() || undefined, FLAG_ID)
    return id === undefined ? undefined : { kind, id }
  }

/** Each `acao` the pages send, and how to read the rest of its form. */
const PARSERS: Readonly<Record<string, Parse>> = {
  denunciar: (form) => {
    const about = aboutTarget(form)
    const text = form.text?.trim() || undefined
    return about && { kind: 'flag', ...about, ...(text && { text }) }
  },
  'ocultar-item': (form) => {
    const about = aboutTarget(form)
    return about && { kind: 'hide-target', ...about }
  },
  bloquear: onProfile('block'),
  desbloquear: onProfile('unblock'),
  ocultar: onFlag('hide'),
  manter: onFlag('dismiss'),
  'ocultar-perfil': onFlag('profile-hide'),
}

/** The form as an action; undefined for a form the pages never send. */
export function parseModeration(
  form: ModerationActionInput,
): ModerationAction | undefined {
  const acao = form.action?.trim() || undefined
  return acao !== undefined && Object.hasOwn(PARSERS, acao)
    ? PARSERS[acao]?.(form)
    : undefined
}

/** The pages a Moderação form goes back to: a Perfil, and the pages of a
 * watch or an import day of her Histórico (#1747: a fato id, its `:` as
 * `%3A`, or `<kind>.<day>`), of a Lista and of a film she watched (#1682),
 * whose comments it reports (#602), and Bloqueados (#993). */
const BACK =
  /^\/(?:meu-gosto|operacoes|amigos\/bloqueados|u\/[a-z0-9-]+(?:\/(?:diario|lista|viu)\/[0-9a-z-]+|\/historico\/[\w.-]+(?:%3A[\w.-]+)*)?)$/

/** The page in `voltar`, when it is one of them; Meu gosto otherwise. */
export const moderationBack = (form: ModerationActionInput): string => {
  const back = form.back?.trim() || undefined
  return back !== undefined && BACK.test(back) ? back : '/meu-gosto'
}
