import type { ReactionsCommand } from '#/content/social-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// Curtidas and Comentários públicos (#602, map #459): what a page shows of
// an item (`socialCounts`, `publicComments`, whose the item is) and the one
// form route that hearts, comments, edits and removes, as the logged-in
// Pessoa (`heart`, `unheart`, `comment`, `commentEdit`, `commentRemove`).
// The engine decides who may: a public item she sees, never a heart on her
// own, an edit by the comment's author only, a removal by it or by the
// item's author. Server only.

import {
  comment,
  commentEdit,
  commentRemove,
  heart,
  publicComments,
  socialCounts,
  socialTarget,
  unheart,
  type Engine,
  type ErrorOutput,
  type PublicCommentJson,
} from '@filmes/engine'
import {
  parseReactionForm,
  reactionsHref,
  type ReactionAnswer,
  type ReactionPost,
} from '#/content/reaction-form'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** What the page shows under an item: its Curtidas and comments as the
 * viewer sees them, and who may do what with them. */
export type ReactionsData = {
  readonly target: string
  /** The slug of the item's author, who removes any comment on it. */
  readonly owner: string
  /** Her slug, or null for nobody logged in. */
  readonly viewer: string | null
  readonly hearts: number
  readonly hearted: boolean
  /** The comments she sees, on every page. */
  readonly total: number
  /** The first page of them, oldest first. */
  readonly comments: readonly PublicCommentJson[]
  readonly more: boolean
}

/** Nothing to show: an item gone in between, or an engine failure, which
 * goes to the log. */
const unread = (outcome: { output: ErrorOutput }) => {
  if (outcome.output.error.code !== 'not_found') logEngineError(outcome)
  return null
}

/** The item's Curtidas and comments for `viewer`; null when it is not
 * there for her, or the engine cannot run (logged). */
export async function reactionsOf(
  engine: Engine,
  target: string,
  viewer: string | null,
): Promise<ReactionsData | null> {
  const item = await engine.run(socialTarget(target))
  if (item.exitCode !== 0) {
    logEngineError(item)
    return null
  }
  if (item.output === null) return null
  const [counts, thread] = await Promise.all([
    engine.run(socialCounts({ targets: [target], viewer })),
    engine.run(publicComments({ target, viewer })),
  ])
  if (counts.exitCode !== 0) return unread(counts)
  if (thread.exitCode !== 0) return unread(thread)
  const [count] = counts.output
  return {
    target,
    owner: item.output.owner,
    viewer,
    hearts: count?.hearts ?? 0,
    hearted: count?.hearted ?? false,
    total: thread.output.total,
    comments: thread.output.comments,
    more: thread.output.more,
  }
}

const run = (engine: Engine, post: ReactionPost, owner: Owner) => {
  const author = { name: owner.name, email: owner.email }
  const options = { owner: owner.person }
  switch (post.kind) {
    case 'heart':
      return engine.run(heart({ target: post.target, author }), options)
    case 'unheart':
      return engine.run(unheart({ target: post.target, author }), options)
    case 'comment':
      return engine.run(
        comment({ target: post.target, text: post.text, author }),
        options,
      )
    case 'edit':
      return engine.run(
        commentEdit({ id: post.id, text: post.text, author }),
        options,
      )
    case 'remove':
      return engine.run(commentRemove({ id: post.id, author }), options)
  }
}

const DONE: Partial<Record<ReactionPost['kind'], ReactionAnswer>> = {
  comment: 'comentado',
  edit: 'editado',
  remove: 'apagado',
}

function refusalOf(outcome: { output: ErrorOutput }): ReactionAnswer {
  const { code, reason } = outcome.output.error
  if (reason === 'no_account') return 'conta'
  if (reason === 'text_required' || reason === 'text_too_long') return 'pedido'
  if (code === 'not_found' || code === 'invalid_usage') return 'alvo'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Where on the page the answer lands. */
const anchorOf = (post: ReactionPost) =>
  post.kind === 'heart' || post.kind === 'unheart' ? 'curtidas' : 'comentarios'

/** `POST /reacoes/enviar`: hearts, comments, edits or removes as the
 * logged-in Pessoa, and goes back to the page it came from saying what it
 * did or why not (`?reacao=`). A refused edit keeps its form open. Only a
 * form of this site, and nobody logged in goes to the login. */
export async function reactionAction(
  request: ReactionsCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const post = parseReactionForm(request.data)
  if (post === null) return destination('/')
  const outcome = await run(engine, post, poster)
  const at = anchorOf(post)
  if (outcome.exitCode !== 0) {
    const answer = refusalOf(outcome)
    const editing =
      post.kind === 'edit' && answer !== 'alvo' ? post.id : undefined
    return destination(reactionsHref(post.back, { answer, editing, at }))
  }
  return destination(reactionsHref(post.back, { answer: DONE[post.kind], at }))
}

/** The item's Curtidas and comments for the app. */
export const appReactions = (target: string, viewer: string | null) =>
  reactionsOf(appEngine(), target, viewer)

/** The form route for the app: the logged-in Pessoa, the process's engine. */
export const serveReactions = async (request: ReactionsCommand) => {
  const { owner, origin } = await identity(request.http)
  return reactionAction(request, owner, appEngine(), origin)
}
