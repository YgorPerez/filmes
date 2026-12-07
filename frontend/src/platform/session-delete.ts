import { deleteSession } from '@filmes/engine'
import { SESSION_DELETED, SESSIONS_PATH } from '#/content/session-paths'
import { appEngine } from './engine'
import { appPoster, formPoster, seeOther } from './form-post'

/** Where the deletion goes back to: the home and Nova Sessão ask "Como
 * foi?" with a "Não vimos nada" that deletes (#546); else the list, which
 * says "Sessão excluída." (#936). */
const BACK = new Set(['/', '/sessoes/nova'])
const backTo = (value: FormDataEntryValue | null) =>
  typeof value === 'string' && BACK.has(value)
    ? value
    : `${SESSIONS_PATH}?${SESSION_DELETED}`

export async function serveSessionDeletion(request: Request, id: string) {
  const { owner, origin } = await appPoster(request)
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster

  const form = await request.formData()
  const mode = form.get('modo')
  const back = backTo(form.get('voltar'))
  if (mode !== null && mode !== 'keep_taste' && mode !== 'erase')
    return new Response('Opção de exclusão inválida.', { status: 400 })

  const result = await appEngine().run(
    deleteSession({ session: id, mode: mode ?? undefined }),
    { owner: poster.person },
  )
  if (result.exitCode === 0 || result.output.error.code === 'deleted_session')
    return seeOther(back)
  return new Response(result.output.error.message, {
    status: 409,
    headers: { 'Cache-Control': 'private, no-store' },
  })
}
