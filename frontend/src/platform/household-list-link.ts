// "Queremos ver" on the Link da Sessão (#502): a Presente of the Session's
// Casa puts a film on the Lista da Casa, or takes it off, from the film
// sheet. The post revalidates the link (`resolveSessionLink`) and takes the
// Session, the Presente and the Casa from it, never from the form; the
// Session's Dono signs the change (ADR 0005). Server only.

import type { Engine } from '@filmes/engine'
import { field } from '#/content/form-fields'
import { parseHouseholdListForm } from '#/content/household-list-form'
import {
  sessionLinkPath,
  sessionLinkSearch,
} from '#/content/session-link-address'
import { appEngine, logEngineError } from './engine'
import { appPoster, seeOther } from './form-post'
import { changeList } from './household-list'
import { fromThisSite } from './same-site'
import { serverEnv } from './server-env'
import { resolveSessionLink } from './session-link'

/** `POST /participar/lista`: changes the list as the link's Presente and
 * goes back to `volta`, else the link's film list; `lista=falha` after it
 * when the engine refused. A link that no longer opens, or a Presente not
 * in the Session's Casa, goes to `/participar`. */
export async function linkListAction(
  request: Request,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
): Promise<Response> {
  if (!fromThisSite(request, origin))
    return new Response('Origem recusada', { status: 403 })
  const form = await request.formData()
  const search = sessionLinkSearch({
    sessao: field(form, 'sessao'),
    chave: field(form, 'chave'),
    presente: field(form, 'presente'),
  })
  const link = await resolveSessionLink(search, engine, database, viewer)
  if (!link?.selected || !link.wanted || !search.chave)
    return seeOther('/participar')
  const home = sessionLinkPath(link.session, search.chave, link.selected.person)
  const asked = parseHouseholdListForm(form)
  const back = asked?.back ?? home
  if (asked === null) return seeOther(`${home}&lista=falha`)
  const done = await changeList(
    engine,
    link.wanted.list.household,
    asked,
    link.wanted.signer,
    link.selected.person,
  )
  if (done.exitCode === 0) return seeOther(back)
  logEngineError(done)
  return seeOther(`${home}&lista=falha`)
}

/** The route's, for the app. */
export const serveLinkList = (request: Request) => {
  const { owner, origin } = appPoster(request)
  return linkListAction(
    request,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}
