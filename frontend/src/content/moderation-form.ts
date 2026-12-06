// The Moderação forms (#604, map #459) and what a page says after one:
// `?moderacao=<notice>` or `?moderacao-erro=<refusal>`. The Denunciar and
// Bloquear of a Perfil, the Desbloquear of Meu gosto and the admins'
// answers to a Denúncia all post to `/moderacao/acao`, which goes back to
// the page in `voltar`. Client-safe: the pages and the form route use it.

import type { FlagReason } from '@filmes/engine'
import { field, oneOf, within } from './form-fields'

/** Where every Moderação form posts. */
export const MODERATION_ACTION = '/moderacao/acao'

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

const TARGET = /^[a-z]+:[^\s/]+$/
const HANDLE = /^[a-z0-9-]+$/
const FLAG_ID = /^[0-9]+$/

const matching = (value: string | undefined, pattern: RegExp) =>
  value !== undefined && pattern.test(value) ? value : undefined

/** The form as an action; undefined for a form the pages never send. */
export function parseModeration(form: FormData): ModerationAction | undefined {
  const acao = oneOf(
    [
      'denunciar',
      'bloquear',
      'desbloquear',
      'ocultar',
      'manter',
      'ocultar-perfil',
    ],
    field(form, 'acao'),
  )
  const handle = matching(field(form, 'perfil'), HANDLE)
  const id = matching(field(form, 'denuncia'), FLAG_ID)
  switch (acao) {
    case 'denunciar': {
      const target = matching(field(form, 'alvo'), TARGET)
      const reason = oneOf(FLAG_REASONS, field(form, 'motivo'))
      const text = field(form, 'texto')
      if (target === undefined || reason === undefined) return undefined
      return { kind: 'flag', target, reason, ...(text && { text }) }
    }
    case 'bloquear':
    case 'desbloquear':
      return handle === undefined
        ? undefined
        : { kind: acao === 'bloquear' ? 'block' : 'unblock', handle }
    case 'ocultar':
    case 'manter':
    case 'ocultar-perfil':
      return id === undefined
        ? undefined
        : {
            kind:
              acao === 'ocultar'
                ? 'hide'
                : acao === 'manter'
                  ? 'dismiss'
                  : 'profile-hide',
            id,
          }
    default:
      return undefined
  }
}

/** The pages a Moderação form goes back to. */
const BACK = /^\/(?:meu-gosto|operacoes|u\/[a-z0-9-]+)$/

/** The page in `voltar`, when it is one of them; Meu gosto otherwise. */
export const moderationBack = (form: FormData): string => {
  const back = field(form, 'voltar')
  return back !== undefined && BACK.test(back) ? back : '/meu-gosto'
}
