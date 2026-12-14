import {
  type Mutation,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
} from './form-post'
import { deleteSession } from '@filmes/engine'
import { SESSION_DELETED, SESSIONS_PATH } from '#/content/session-paths'
import { appEngine } from './engine'

/** Where the deletion goes back to: the home and Nova Sessão ask "Como
 * foi?" with a "Não vimos nada" that deletes (#546); else the list, which
 * says "Sessão excluída." (#936). */
const BACK = new Set(['/', '/sessoes/nova'])
const backTo = (value: FormDataEntryValue | null) =>
  typeof value === 'string' && BACK.has(value)
    ? value
    : `${SESSIONS_PATH}?${SESSION_DELETED}`

export async function serveSessionDeletion(request: Mutation, id: string) {
  const { owner, origin } = await identity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster

  const form = request.fields
  const mode = form.get('modo')
  const back = backTo(form.get('voltar'))
  if (mode !== null && mode !== 'keep_taste' && mode !== 'erase')
    return rejected('Opção de exclusão inválida.', 400)

  const result = await appEngine().run(
    deleteSession({ session: id, mode: mode ?? undefined }),
    { owner: poster.person },
  )
  if (result.exitCode === 0 || result.output.error.code === 'deleted_session')
    return destination(back)
  return rejected(result.output.error.message, 409)
}
