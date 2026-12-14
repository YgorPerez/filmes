import type { DiaryCommand } from '#/content/social-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// The Diário page (#593): the logged-in Dono's entries, newest first, and
// the one form route (`DIARY_SEND_PATH`) that registers a film, edits an
// entry or removes one, as her own Pessoa (`diaryAdd`, `diaryEdit`,
// `diaryRemove`), signing the commit. Server only.

import {
  diaryAdd,
  diaryEdit,
  diaryList,
  diaryRemove,
  type DiaryEntryJson,
  type DiaryList,
  type DiaryRemoveResult,
  type Engine,
  type ErrorOutput,
  type Outcome,
} from '@filmes/engine'
import {
  DIARY_PAGE_SIZE,
  parseDiaryForm,
  type DiaryNotice,
  type DiaryPost,
  type DiaryRefusal,
} from '#/content/diary-form'
import { DIARY_PATH } from '#/content/paths'
import { appEngine, logEngineError } from './engine'
import type { Rater } from './ratings'

/** What the page and the form route need from the engine. */
export interface Diaries {
  list(person: string, page: number): Promise<Outcome<DiaryList>>
  /** Acts on her Diário as the Dono `owner`, who signs the commit. */
  write(
    post: DiaryPost,
    owner: Rater,
  ): Promise<Outcome<DiaryEntryJson | DiaryRemoveResult>>
}

export function diaryFromEngine(engine: Engine): Diaries {
  return {
    list: (person, page) =>
      engine.run(
        diaryList({
          handle: person,
          viewer: person,
          page,
          pageSize: DIARY_PAGE_SIZE,
        }),
        { owner: person },
      ),
    write: (post, owner) => {
      const author = { name: owner.name, email: owner.email }
      const options = { owner: owner.person }
      switch (post.kind) {
        case 'add':
          return engine.run(
            diaryAdd({ film: post.film, ...post.fields, author }),
            options,
          )
        case 'edit':
          return engine.run(
            diaryEdit({ id: post.id, ...post.fields, author }),
            options,
          )
        case 'remove':
          return engine.run(diaryRemove({ id: post.id, author }), options)
      }
    },
  }
}

/** Her entries on `page`, or null when the engine cannot run (logged). */
export async function myDiaryPage(
  owner: Pick<Rater, 'person'>,
  diaries: Diaries,
  page: number,
): Promise<DiaryList | null> {
  const list = await diaries.list(owner.person, page)
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  return list.output
}

function refusalOf(outcome: { output: ErrorOutput }): DiaryRefusal {
  const { code } = outcome.output.error
  if (code === 'invalid_usage') return 'pedido'
  if (code === 'unknown_target' || code === 'not_found') return 'alvo'
  logEngineError(outcome)
  return failureOf(outcome)
}

const DONE: Record<DiaryPost['kind'], DiaryNotice> = {
  add: 'registrado',
  edit: 'editado',
  remove: 'apagado',
}

/** The page again, with `params` and the page she was on. */
function back(params: Record<string, string>, page: number): Result {
  const query = new URLSearchParams(params)
  if (page > 1) query.set('pagina', String(page))
  return destination(`${DIARY_PATH}?${query.toString()}`)
}

/** Where a refused post goes back: the form with the film or the entry it
 * held, unless what it named is gone. */
function refused(post: DiaryPost, why: DiaryRefusal): Result {
  const keep: Record<string, string> = { erro: why }
  if (why !== 'alvo' && post.kind === 'add') keep.filme = post.film
  if (why !== 'alvo' && post.kind === 'edit') keep.editar = post.id
  return back(keep, post.page)
}

/** `POST /diario/enviar`: registers, edits or removes an entry of the
 * logged-in Dono's Diário, and goes back to the page saying what it did
 * (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this
 * site: the page gate does not cover this route. */
export async function diaryAction(
  request: DiaryCommand,
  owner: Rater | null,
  diaries: Diaries,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const post = parseDiaryForm(request.data)
  if (post === null) return back({ erro: 'pedido' }, 1)
  const outcome = await diaries.write(post, poster)
  if (outcome.exitCode !== 0) return refused(post, refusalOf(outcome))
  return back({ feito: DONE[post.kind] }, post.page)
}

const appDiaries = () => diaryFromEngine(appEngine())

/** Her Diário's `page`, for the logged-in Dono. */
export const appMyDiary = (owner: { person: string }, page: number) =>
  myDiaryPage(owner, appDiaries(), page)

/** The form route for the app: the logged-in Dono, the process's engine. */
export const serveDiary = async (request: DiaryCommand) => {
  const { owner, origin } = await identity(request.http)
  return diaryAction(request, owner, appDiaries(), origin)
}
