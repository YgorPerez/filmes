// The Histórico (#1743, map #1740): a page of a Pessoa's watches as the
// viewer sees them (`history`), each with its film's poster, for `/historico`
// and the Perfil; and the one form route (`HISTORY_SEND_PATH`) that edits
// or removes one of hers. An app watch is a `pessoa` edit of her Já visto
// (`People`); a Diário entry became one (#1744). A watch her connected Trakt
// gave is a `traktWatchEdit` or `traktWatchRemove` (#1745), which also go
// to Trakt; a Sessão's watch only takes "só eu" (`sessionWatchPrivacy`,
// map #1740); another import's watch is not hers to change here. Server
// only.

import {
  filmCovers,
  history,
  sessionWatchPrivacy,
  traktWatchEdit,
  traktWatchRemove,
  type Engine,
  type ErrorOutput,
  type HistoryItem,
  type Outcome,
  type TraktWatchResult,
  type ViewAs,
} from '@filmes/engine'
import {
  HISTORY_PATH,
  parseHistoryForm,
  type HistoryNotice,
  type HistoryPost,
  type HistoryRefusal,
  type HistoryWarning,
} from '#/content/history-form'
import type { PersonAction } from '#/content/person-action'
import { appEngine, logEngineError } from './engine'
import type { HistoryCommand } from '#/content/social-inputs'
import {
  type Result,
  authorize,
  destination,
  failureOf,
  identity,
  isResult,
} from './form-post'
import type { Owner } from './owners'
import { peopleFromEngine, type People } from './people'

/** A watch with its film's poster. */
export type HistoryCard = HistoryItem & { poster: string | null }

export type HistoryScreenPage = {
  items: readonly HistoryCard[]
  /** How many watches the viewer sees in all. */
  total: number
  /** The `before` of the next page; null on the last. */
  next: string | null
}

/** A page of the Histórico of `person` after `before`, as `viewer` sees it
 * (`as` her follower on her own, #1683); `'unknown'` where she has no
 * Perfil for him, null when the engine cannot run (logged). */
export async function historyPage(
  engine: Engine,
  person: string,
  viewer: string | null,
  before?: string,
  as: ViewAs = 'self',
): Promise<HistoryScreenPage | 'unknown' | null> {
  const page = await engine.run(
    history({
      person,
      viewer,
      ...(as === 'follower' && { as }),
      ...(before !== undefined && { before }),
    }),
  )
  if (page.exitCode !== 0) {
    if (page.output.error.code === 'not_found') return 'unknown'
    logEngineError(page)
    return null
  }
  const films = [...new Set(page.output.items.map((item) => item.film))]
  const covers =
    films.length === 0
      ? null
      : await engine.run(filmCovers({ films })).then((outcome) => {
          if (outcome.exitCode === 0) return outcome.output
          logEngineError(outcome)
          return null
        })
  return {
    items: page.output.items.map((item) => ({
      ...item,
      poster: covers?.[item.film] ?? null,
    })),
    total: page.output.total,
    next: page.output.next,
  }
}

/** The `pessoa` action an edit or a removal of an app watch is. */
function appAction(post: HistoryPost): PersonAction {
  if (post.kind === 'remove')
    return { kind: 'remove', what: 'seen', id: post.id }
  const { fields } = post
  return {
    kind: 'edit',
    what: 'seen',
    id: post.id,
    rating: fields.rating === null ? null : `${fields.rating}/10`,
    ...(fields.watched !== undefined && { watched: fields.watched }),
    rewatch: fields.rewatch,
    text: fields.text,
    spoiler: fields.spoiler,
    private: fields.private,
  }
}

/** Edits or removes a watch her connected Trakt gave, here and there. */
export type TraktWatches = {
  write: (post: HistoryPost, owner: Owner) => Promise<Outcome<TraktWatchResult>>
}

export function traktWatchesFromEngine(engine: Engine): TraktWatches {
  return {
    write: (post, owner) => {
      const by = {
        person: owner.person,
        id: post.id,
        author: { name: owner.name, email: owner.email },
      }
      if (post.kind === 'remove')
        return engine.run(traktWatchRemove(by), { owner: owner.person })
      const { watched, rating } = post.fields
      return engine.run(
        traktWatchEdit({
          ...by,
          rating,
          // A Trakt play always has a day: "não lembro" keeps it.
          ...(typeof watched === 'string' && { watched }),
        }),
        { owner: owner.person },
      )
    },
  }
}

/** Marks her watch of a Sessão "só eu", or public again. */
export type SessionWatches = {
  setPrivate: (
    id: string,
    hidden: boolean,
    owner: Owner,
  ) => Promise<Outcome<unknown>>
}

export function sessionWatchesFromEngine(engine: Engine): SessionWatches {
  return {
    setPrivate: (id, hidden, owner) =>
      engine.run(
        sessionWatchPrivacy({
          person: owner.person,
          id,
          private: hidden,
          author: { name: owner.name, email: owner.email },
        }),
        { owner: owner.person },
      ),
  }
}

/** Why a change kept here did not reach Trakt, if it did not. */
const warningOf = (outcome: Outcome<unknown>): HistoryWarning | null => {
  if (outcome.exitCode !== 0) return null
  const result = outcome.output as Partial<TraktWatchResult>
  if (result.warnings === undefined || result.warnings.length === 0) return null
  return result.warnings.some((w) => w.includes('reconecte'))
    ? 'reconectar'
    : 'trakt'
}

/** Runs the post as the logged-in Dono on her own watch. */
function write(
  post: HistoryPost,
  owner: Owner,
  people: People,
  trakt: TraktWatches,
  sessions: SessionWatches,
): Promise<Outcome<unknown>> {
  if (post.origin === 'trakt') return trakt.write(post, owner)
  // A Sessão's watch is never removed here: the form has no Apagar.
  if (post.origin === 'sessao' && post.kind === 'edit')
    return sessions.setPrivate(post.id, post.fields.private, owner)
  return people.act(owner.person, appAction(post), owner)
}

function refusalOf(outcome: { output: ErrorOutput }): HistoryRefusal {
  const { code } = outcome.output.error
  if (code === 'invalid_usage') return 'pedido'
  if (code === 'not_found' || code.startsWith('unknown_')) return 'alvo'
  logEngineError(outcome)
  return failureOf(outcome)
}

const DONE: Record<HistoryPost['kind'], HistoryNotice> = {
  edit: 'editado',
  remove: 'apagado',
}

const back = (params: Record<string, string>): Result =>
  destination(`${HISTORY_PATH}?${new URLSearchParams(params).toString()}`)

/** `POST /historico/enviar`: edits or removes a watch of the logged-in
 * Dono's Histórico, and goes back to it saying what it did (`?feito=`) or
 * why not (`?erro=`). Only a Dono, and only a form of this site: the page
 * gate does not cover this route. */
export async function historyAction(
  request: HistoryCommand,
  owner: Owner | null,
  people: People,
  trakt: TraktWatches,
  sessions: SessionWatches,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const post = parseHistoryForm(request.data)
  if (post === null) return back({ erro: 'pedido' })
  const outcome = await write(post, poster, people, trakt, sessions)
  if (outcome.exitCode !== 0)
    return back({ erro: refusalOf(outcome as { output: ErrorOutput }) })
  const warning = post.origin === 'trakt' ? warningOf(outcome) : null
  return back({
    feito: DONE[post.kind],
    ...(warning !== null && { aviso: warning }),
  })
}

/** A page of the Histórico for the app. */
export const appHistoryPage = (
  person: string,
  viewer: string | null,
  before?: string,
  as: ViewAs = 'self',
) => historyPage(appEngine(), person, viewer, before, as)

/** The form route for the app: the logged-in Dono, the process's engine. */
export const serveHistory = async (request: HistoryCommand) => {
  const { owner, origin } = await identity(request.http)
  const engine = appEngine()
  return historyAction(
    request,
    owner,
    peopleFromEngine(engine),
    traktWatchesFromEngine(engine),
    sessionWatchesFromEngine(engine),
    origin,
  )
}
