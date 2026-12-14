import type { ReactionsInput } from '#/content/social-inputs'
import { within } from './form-fields'

// Curtidas and Comentários públicos on a page (#602, map #459): what their
// forms post (`REACTIONS_SEND_PATH`) and what the page hears back in
// `?reacao=`. The read a page's loader makes is in `reactions.ts`. A watch
// that was an entry of the Diário has them on `/u/<handle>/historico/<id>`
// (#1743, #1744; `/u/<handle>/diario/<id>` comes there); a Lista (#596) takes
// them with `readReactions` in its loader and `<Reactions>` on its page.
// Shared by the pages and the server (`platform/reactions.ts`), so nothing
// here imports the engine outside a handler.

/** Where the forms of Curtidas and comments post. */
export const REACTIONS_SEND_PATH = '/reacoes/enviar'

/** The public page of a watch of her Histórico (#1743), by its id or by
 * the id of the Diário entry it was (#1744), or of an import day (#1747). */
export const historyWatchPath = (handle: string, id: string) =>
  `/u/${encodeURIComponent(handle)}/historico/${encodeURIComponent(id)}`

/** The public page of a film she watched, from her Perfil's "Já viu"
 * (#1682, map #1676). */
export const watchedPath = (handle: string, film: string) =>
  `/u/${encodeURIComponent(handle)}/viu/${encodeURIComponent(film)}`

/** A watch's own page, where its Curtidas and comments are (#1747): by the
 * id of the Diário entry it was (#1744), else by its own. */
export const watchPagePath = (
  handle: string,
  watch: { readonly target: string; readonly id: string },
) =>
  historyWatchPath(
    handle,
    watch.target.startsWith('diary:')
      ? watch.target.slice('diary:'.length)
      : watch.id,
  )

/** An item a Curtida or a comment is about: `diary:<id>`, `list:<id>`,
 * `seen:<slug>.<tconst>`, a film she watched (#1678), or
 * `imports:<slug>.<kind>.<day>`, an import day (#1747). */
const TARGET =
  /^(?:(?:diary|list):[0-9a-z-]+|seen:[0-9a-z-]+\.[0-9a-z]+|imports:[0-9a-z-]+\.[a-z]+\.r?\d{4}-\d{2}-\d{2})$/

const isReactionTarget = (value: unknown): value is string =>
  typeof value === 'string' && TARGET.test(value)

/** A comment's id: the day it was written and a number. */
const isCommentId = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}-\d+$/.test(value)

/** A path of this site to go back to, with no query: never another
 * site's (`//host`). The only escape is the `:` of a watch's id (`%3A`,
 * #1747). */
const BACK = /^\/(?!\/)(?:[\w.~/-]|%3A)*$/

/** One post: a Curtida, its undoing, a comment, its edit, its removal. The
 * page it came from (`back`) is where the answer goes. */
export type ReactionPost =
  | { kind: 'heart' | 'unheart'; target: string; back: string }
  | { kind: 'comment'; target: string; text: string; back: string }
  | { kind: 'edit'; id: string; text: string; back: string }
  | { kind: 'remove'; id: string; back: string }

/** The post, or null when a field holds what the page never sends. */
export function parseReactionForm(form: ReactionsInput): ReactionPost | null {
  const back = form.back?.trim() || undefined
  if (back === undefined || !BACK.test(back)) return null
  const target = form.target?.trim() || undefined
  const id = form.id?.trim() || undefined
  // The engine says what an empty or too long text is.
  const text = form.text ?? ''
  switch (form.action) {
    case 'curtir':
    case 'descurtir':
      return isReactionTarget(target)
        ? {
            kind: form.action === 'curtir' ? 'heart' : 'unheart',
            target,
            back,
          }
        : null
    case 'comentar':
      return isReactionTarget(target)
        ? { kind: 'comment', target, text, back }
        : null
    case 'editar-comentario':
      return isCommentId(id) ? { kind: 'edit', id, text, back } : null
    case 'apagar-comentario':
      return isCommentId(id) ? { kind: 'remove', id, back } : null
    default:
      return null
  }
}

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

/** Where a post goes back: the page, with the answer and the comment
 * whose form stays open, at the hearts or the comments. */
export function reactionsHref(
  back: string,
  {
    answer,
    editing,
    at,
  }: { answer?: ReactionAnswer; editing?: string; at?: string } = {},
): string {
  const query = new URLSearchParams()
  if (answer) query.set('reacao', answer)
  if (editing) query.set('comentario', editing)
  const text = query.toString()
  return `${back}${text ? `?${text}` : ''}${at ? `#${at}` : ''}`
}

/** `<kind>:<id>` when it is an item Curtidas and comments are about, else
 * null. */
export const reactionTarget = (value: unknown): string | null =>
  isReactionTarget(value) ? value : null
