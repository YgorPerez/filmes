import type { LinkListCommand } from '#/content/household-inputs'
import { type Result, identity, rejected, destination } from './form-post'
// "Queremos ver" on the Link da Sessão (#502): a Presente of the Session's
// Casa puts a film on the Lista da Casa, or takes it off, from the film
// sheet. The post revalidates the link (`resolveSessionLink`) and takes the
// Session, the Presente and the Casa from it, never from the form; the
// Session's Dono signs the change (ADR 0005). Server only.

import type { Engine } from '@filmes/engine'
import { parseHouseholdListForm } from '#/content/household-list-form'
import { fromThisSite } from './same-site'
import {
  sessionLinkSearch,
  sessionLinkPath,
} from '#/content/session-link-address'
import { appEngine, logEngineError } from './engine'
import { changeList } from './household-list'
import { serverEnv } from './server-env'
import { resolveSessionLink } from './session-link'

/** `POST /participar/lista`: changes the list as the link's Presente and
 * goes back to `volta`, else the link's film list; `lista=falha` after it
 * when the engine refused. A link that no longer opens, or a Presente not
 * in the Session's Casa, goes to `/participar`. */
export async function linkListAction(
  request: LinkListCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const form = request.data
  const search = sessionLinkSearch({
    sessao: form.session?.trim() || undefined,
    chave: form.token?.trim() || undefined,
    presente: form.person?.trim() || undefined,
  })
  const link = await resolveSessionLink(search, engine, database, viewer)
  if (!link?.selected || !link.wanted || !search.chave)
    return destination('/participar')
  const home = sessionLinkPath(link.session, search.chave, link.selected.person)
  const asked = parseHouseholdListForm(form)
  const back = asked?.back ?? home
  if (asked === null) return destination(`${home}&lista=falha`)
  const done = await changeList(
    engine,
    link.wanted.list.household,
    asked,
    link.wanted.signer,
    link.selected.person,
  )
  if (done.exitCode === 0) return destination(back)
  logEngineError(done)
  return destination(`${home}&lista=falha`)
}

/** The route's, for the app. */
export const serveLinkList = async (request: LinkListCommand) => {
  const { owner, origin } = await identity(request.http)
  return linkListAction(
    request,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}
