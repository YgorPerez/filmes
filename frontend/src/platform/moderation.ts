import type { ModerationActionCommand } from '#/content/social-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
  failureOf,
} from './form-post'
// Moderação on the app (#604, map #459, the engine's #603): the forms of
// `/moderacao/acao` (a Denúncia and a Bloqueio from a Perfil, Desbloquear
// in Meu gosto, and the admins' Ocultar, Manter and Ocultar perfil in
// Operações), the admins' queue, her Bloqueados and a Perfil as the
// logged-in Pessoa sees it, with the notice of an Oculto. Every call runs
// as the request's Conta (`engine.ts`). Server only.

import {
  blocking,
  dismissFlag,
  flag,
  flagQueue,
  hide,
  profileHide,
  publicProfile,
  block,
  unblock,
  type BlockedPerson,
  type Engine,
  type ErrorOutput,
  type FlagView,
  type Outcome,
  type PublicProfile,
} from '@filmes/engine'
import {
  BLOCKED_PATH,
  FLAG_REASON_LABELS,
  moderationBack,
  parseModeration,
  type ModerationAction,
  type ModerationNotice,
  type ModerationRefusal,
} from '#/content/moderation-form'
import { appEngine, logEngineError } from './engine'

/** What Moderação needs of the logged-in Dono: her Pessoa, and whether
 * admin. */
export type Moderator = { person: string; admin: boolean }

type Done = Outcome<unknown>

/** What the screens need from the engine. */
export interface Moderation {
  flag(
    target: string,
    reason: FlagView['reason'],
    text: string | undefined,
  ): Promise<Done>
  block(handle: string): Promise<Done>
  unblock(handle: string): Promise<Done>
  queue(): Promise<Outcome<readonly FlagView[]>>
  dismiss(id: string): Promise<Done>
  hide(target: string, reason: string): Promise<Done>
  profileHide(handle: string, reason: string): Promise<Done>
  blocking(): Promise<Outcome<readonly BlockedPerson[]>>
  profile(
    handle: string,
    viewer: string | null,
  ): Promise<Outcome<PublicProfile>>
}

export function moderationFromEngine(engine: Engine): Moderation {
  return {
    flag: (target, reason, text) =>
      engine.run(flag({ target, reason, ...(text && { text }) })),
    block: (handle) => engine.run(block({ handle })),
    unblock: (handle) => engine.run(unblock({ handle })),
    queue: () => engine.run(flagQueue({})),
    dismiss: (id) => engine.run(dismissFlag({ id })),
    hide: (target, reason) => engine.run(hide({ target, reason })),
    profileHide: (handle, reason) =>
      engine.run(profileHide({ handle, reason })),
    blocking: () => engine.run(blocking),
    profile: (handle, viewer) => engine.run(publicProfile({ handle, viewer })),
  }
}

/** The output, or null when the engine failed (to the log). */
const outputOf = <A>(outcome: Outcome<A>): A | null => {
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** The admins' queue: the open Denúncias, oldest first; null for anyone
 * else, or when the engine cannot answer. */
export async function flagsQueuePage(
  moderation: Moderation,
): Promise<readonly FlagView[] | null> {
  const outcome = await moderation.queue()
  if (outcome.exitCode !== 0 && outcome.output.error.reason === 'not_admin')
    return null
  return outputOf(outcome)
}

/** Her Bloqueados, by name; null when the engine cannot answer. */
export const blockedPage = async (moderation: Moderation) =>
  outputOf(await moderation.blocking())

/** The Perfil at `handle` as `viewer` sees it; null when she does not see
 * it (closed, hidden, blocked, unknown) or the engine cannot answer. */
export async function moderatedProfilePage(
  moderation: Moderation,
  handle: string,
  viewer: string | null,
): Promise<PublicProfile | null> {
  const outcome = await moderation.profile(handle, viewer)
  if (outcome.exitCode !== 0 && outcome.output.error.code === 'not_found')
    return null
  return outputOf(outcome)
}

/** Why the engine refused, as the page says it. */
function refusalOf(outcome: { output: ErrorOutput }): ModerationRefusal {
  const { code, reason } = outcome.output.error
  if (code === 'not_found') return 'sumiu'
  if (reason === 'text_required' || reason === 'text_too_long') return 'texto'
  if (code === 'invalid_usage') return 'pedido'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Where a block or an unblock lands: her Bloqueados, since the Perfil she
 * blocked is gone for her. */
const BLOCKED = BLOCKED_PATH

type Answer = { to: string; notice: ModerationNotice; hash?: string }

/** Runs an admin's answer to the Denúncia `id`: Ocultar hides its target,
 * Ocultar perfil also the whole Perfil of whose it is, Manter dismisses
 * it. The reason of the Denúncia is the notice its author sees. */
async function decide(
  moderation: Moderation,
  action: Extract<ModerationAction, { id: string }>,
): Promise<Done | 'gone'> {
  if (action.kind === 'dismiss') return moderation.dismiss(action.id)
  const queue = await moderation.queue()
  if (queue.exitCode !== 0) return queue
  const found = queue.output.find((f) => f.id === action.id)
  if (found === undefined) return 'gone'
  const reason = FLAG_REASON_LABELS[found.reason]
  const hidden = await moderation.hide(found.target, reason)
  if (action.kind === 'hide' || hidden.exitCode !== 0) return hidden
  return moderation.profileHide(found.owner, reason)
}

const NOTICES: Readonly<Record<ModerationAction['kind'], ModerationNotice>> = {
  flag: 'denunciado',
  block: 'bloqueado',
  unblock: 'desbloqueado',
  hide: 'ocultado',
  dismiss: 'mantido',
  'profile-hide': 'perfil-ocultado',
  'hide-target': 'item-ocultado',
}

async function run(
  moderation: Moderation,
  action: ModerationAction,
): Promise<Done | 'gone'> {
  switch (action.kind) {
    case 'flag':
      return moderation.flag(action.target, action.reason, action.text)
    case 'block':
      return moderation.block(action.handle)
    case 'unblock':
      return moderation.unblock(action.handle)
    case 'hide-target':
      return moderation.hide(action.target, FLAG_REASON_LABELS[action.reason])
    default:
      return decide(moderation, action)
  }
}

/** `POST /moderacao/acao`: one Moderação form, and back to its page with
 * what it did. Only a Dono, from a form of this site; the admins' answers
 * only an admin. */
export async function moderationAction(
  request: ModerationActionCommand,
  owner: Moderator | null,
  moderation: Moderation,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const action = parseModeration(form)
  const back = moderationBack(form)
  if (action === undefined) return destination(`${back}?moderacao-erro=pedido`)
  if (('id' in action || action.kind === 'hide-target') && !poster.admin)
    return rejected('Só para admin', 403)
  const answer: Answer =
    action.kind === 'block' || action.kind === 'unblock'
      ? { to: BLOCKED, notice: NOTICES[action.kind] }
      : {
          to: back,
          notice: NOTICES[action.kind],
          // A comment's page lands back at its comments.
          ...('target' in action &&
            action.target.startsWith('comment:') && { hash: '#comentarios' }),
        }
  const done = await run(moderation, action)
  if (done === 'gone') return destination(`${back}?moderacao-erro=sumiu`)
  if (done.exitCode !== 0)
    return destination(`${back}?moderacao-erro=${refusalOf(done)}`)
  return destination(
    `${answer.to}?moderacao=${answer.notice}${answer.hash ?? ''}`,
  )
}

// --- the app's -----------------------------------------------------------------

const appModeration = () => moderationFromEngine(appEngine())

/** The form's route for the app: the logged-in Dono, the process's engine. */
export const serveModerationAction = async (
  request: ModerationActionCommand,
) => {
  const { owner, origin } = await identity(request.http)
  return moderationAction(request, owner, appModeration(), origin)
}

/** The admins' queue for the app. */
export const appFlagsQueue = () => flagsQueuePage(appModeration())

/** Her Bloqueados for the app. */
export const appBlocked = () => blockedPage(appModeration())

/** A Perfil for the app, as `viewer` sees it. */
export const appProfile = (handle: string, viewer: string | null) =>
  moderatedProfilePage(appModeration(), handle, viewer)
