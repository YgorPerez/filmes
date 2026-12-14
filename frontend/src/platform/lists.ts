import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// The Listas of the app (#596, map #459): hers at `/listas`, her editor,
// the page anyone opens under her Perfil, and the four posts (create, save,
// delete, copy), over the engine's Listas (#595) and its Visibilidade. A
// Lista someone may not see is the same 404 as one that does not exist.

import {
  filmCovers,
  listClone,
  listCreate,
  listDelete,
  listEdit,
  listGet,
  listsOf,
  publicProfile,
  type Engine,
  type ErrorOutput,
  type FilmListJson,
} from '@filmes/engine'
import type { ListEdit } from '#/content/list-mutations'
import {
  listEditorPath,
  MY_LISTS,
  type ListRefusal,
} from '#/content/household-form'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

type Command<T> = { http: Request; headers: Headers; data: T }

/** Who looks at a public Lista: her, another logged-in Pessoa (who may
 * copy it), or a visitor with no login. */
type ListViewer = 'owner' | 'other' | 'visitor'

/** What `/u/<handle>/lista/<id>` shows. */
export type PublicList = {
  list: FilmListJson
  /** Her name, as her Perfil says it. */
  name: string
  /** Each film's poster, or null. */
  covers: Record<string, string | null>
  viewer: ListViewer
}

/** As the logged-in Pessoa: her Conta, or the Dono's. */
const as = (owner: Owner) => ({ owner: owner.person })

/** Her Listas, the last edited first; null when the engine cannot run. A
 * Dono with no Perfil yet has none. */
export async function myLists(
  engine: Engine,
  owner: Owner,
): Promise<readonly FilmListJson[] | null> {
  const outcome = await engine.run(
    listsOf({ handle: owner.person, viewer: owner.person }),
    as(owner),
  )
  if (outcome.exitCode === 0) return outcome.output.lists
  if (outcome.output.error.code === 'not_found') return []
  logEngineError(outcome)
  return null
}

/** Her Lista for the editor; `'unknown'` when it is not hers. */
export async function listEditor(
  engine: Engine,
  owner: Owner,
  id: string,
): Promise<FilmListJson | 'unknown' | null> {
  const outcome = await engine.run(
    listGet({ id, viewer: owner.person }),
    as(owner),
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'not_found') return 'unknown'
    logEngineError(outcome)
    return null
  }
  return outcome.output.owner === owner.person ? outcome.output : 'unknown'
}

/** The Lista at `handle`'s Perfil, as `viewer` sees it. */
export async function publicList(
  engine: Engine,
  handle: string,
  id: string,
  viewer: string | null,
): Promise<PublicList | 'unknown' | null> {
  const [profile, list] = await Promise.all([
    engine.run(publicProfile({ handle, viewer })),
    engine.run(listGet({ id, viewer })),
  ])
  for (const outcome of [profile, list])
    if (outcome.exitCode !== 0) {
      if (outcome.output.error.code === 'not_found') return 'unknown'
      logEngineError(outcome)
      return null
    }
  if (profile.exitCode !== 0 || list.exitCode !== 0) return null
  if (list.output.owner !== profile.output.handle) return 'unknown'
  const covers = await engine.run(
    filmCovers({ films: list.output.items.map((i) => i.film) }),
  )
  return {
    list: list.output,
    name: profile.output.name,
    covers: covers.exitCode === 0 ? covers.output : {},
    viewer:
      viewer === null
        ? 'visitor'
        : viewer === list.output.owner
          ? 'owner'
          : 'other',
  }
}

/** The refusal a page says for an engine error. */
function refusalOf(outcome: { output: ErrorOutput }): ListRefusal {
  const { code, reason } = outcome.output.error
  if (reason === 'name_required') return 'titulo'
  if (reason === 'name_too_long') return 'longo'
  if (reason === 'too_many_films') return 'muitos'
  if (code === 'unknown_film') return 'filme'
  logEngineError(outcome)
  return code === 'not_found' ? 'falha' : failureOf(outcome)
}

const refused = (path: string, refusal: ListRefusal, hash = '') =>
  destination(`${path}?erro=${refusal}${hash}`)

/** "Nova lista": a private Lista with the title, in her editor. She makes
 * it public when it is ready. */
export async function createAction(
  request: Command<{ title: string }>,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const outcome = await engine.run(
    listCreate({ title: request.data.title.trim(), visibility: 'private' }),
    as(poster),
  )
  if (outcome.exitCode !== 0) return refused(MY_LISTS, refusalOf(outcome))
  return destination(`${listEditorPath(outcome.output.id)}?feito=criada`)
}

export async function saveAction(
  request: Command<ListEdit>,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const { query, ...list } = request.data
  const editor = listEditorPath(list.id)
  const outcome = await engine.run(
    listEdit({ ...list, description: list.description || null }),
    as(poster),
  )
  if (outcome.exitCode !== 0) return refused(editor, refusalOf(outcome))
  if (query)
    return destination(
      `${editor}?buscar=${encodeURIComponent(query)}#adicionar`,
    )
  return destination(`${editor}?feito=salva`)
}

/** "Excluir lista": hers, for good. */
async function removeAction(
  request: Command<{ id: string }>,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const id = request.data.id
  const outcome = await engine.run(listDelete({ id }), as(poster))
  if (outcome.exitCode !== 0)
    return refused(listEditorPath(id), refusalOf(outcome))
  return destination(`${MY_LISTS}?feito=excluida`)
}

/** "Copiar para mim": a private copy of a Lista she sees, in her editor. */
export async function cloneAction(
  request: Command<{ id: string }>,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const id = request.data.id
  const outcome = await engine.run(listClone({ id }), as(poster))
  if (outcome.exitCode !== 0) return refused(MY_LISTS, refusalOf(outcome))
  return destination(`${listEditorPath(outcome.output.id)}?feito=copiada`)
}

const serve =
  <T>(
    action: (
      request: Command<T>,
      owner: Owner | null,
      engine: Engine,
      origin: string | undefined,
    ) => Promise<Result>,
  ) =>
  async (request: Command<T>) => {
    const { owner, origin } = await identity(request.http)
    return action(request, owner, appEngine(), origin)
  }

export const serveCreate = serve(createAction)
export const serveSave = serve(saveAction)
export const serveRemove = serve(removeAction)
export const serveClone = serve(cloneAction)

/** Her Listas for the app. */
export const appMyLists = (owner: Owner) => myLists(appEngine(), owner)

/** Her editor for the app, with each film's poster (#1044): a row shows
 * it small beside the title. */
export async function appListEditor(owner: Owner, id: string) {
  const engine = appEngine()
  const list = await listEditor(engine, owner, id)
  if (list === null || list === 'unknown') return list
  const covers = await engine.run(
    filmCovers({ films: list.items.map((i) => i.film) }),
  )
  return { list, covers: covers.exitCode === 0 ? covers.output : {} }
}

/** A public Lista for the app. */
export const appPublicList = (
  handle: string,
  id: string,
  viewer: string | null,
) => publicList(appEngine(), handle, id, viewer)
