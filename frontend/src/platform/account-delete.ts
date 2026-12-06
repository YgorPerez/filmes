// "Excluir minha conta" (#606): the confirmation page's data and its POST.
// The engine deletes her data (`deleteMyAccount`); then the app takes the
// rest out of auth.sqlite: her Trakt connection (the token revoked on
// Trakt first), every login and MCP grant of the Conta. The browser lands
// on the login page, logged out. Server only.

import { accountDeletion, deleteMyAccount } from '@filmes/engine'
import {
  ACCOUNT_DELETED,
  ACCOUNT_DELETION_PAGE,
  type AccountDeletionError,
} from '#/content/account-deletion-form'
import { authFromEnvironment } from './auth'
import { appEngine } from './engine'
import { appPoster, failureOf, formPoster } from './form-post'
import type { Owner } from './owners'
import { requestAccount } from './request-scope'
import { serverEnv } from './server-env'
import { Trakt, traktOptions } from './trakt'

/** What the page shows before she types her handle; null when the engine
 * refuses (the git store, no Conta). */
export async function appAccountDeletion(owner: Owner) {
  const outcome = await appEngine().run(accountDeletion, {
    owner: owner.person,
  })
  return outcome.exitCode === 0 ? outcome.output : null
}

const back = (error: AccountDeletionError) =>
  new Response(null, {
    status: 303,
    headers: {
      Location: `${ACCOUNT_DELETION_PAGE}?erro=${error}`,
      'Cache-Control': 'private, no-store',
    },
  })

export async function serveAccountDeletion(request: Request) {
  const { owner, origin } = await appPoster(request)
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  // The login found her Conta (`auth.ts`); the engine runs as it.
  const account = requestAccount()
  if (account === undefined) return back('indisponivel')

  const form = await request.formData()
  const confirm = form.get('confirmar')
  const outcome = await appEngine().run(
    deleteMyAccount({ confirm: typeof confirm === 'string' ? confirm : '' }),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    const { reason } = outcome.output.error
    if (reason === 'wrong_handle') return back('handle')
    if (reason === 'git_store') return back('indisponivel')
    return back(failureOf(outcome))
  }

  const trakt = traktOptions(serverEnv())
  if (trakt) await new Trakt(trakt).disconnect(poster)
  const clear = authFromEnvironment().eraseAccount({
    account,
    email: poster.email,
    people: outcome.output.people,
  })
  const headers = new Headers({
    Location: `/entrar?${ACCOUNT_DELETED}`,
    'Cache-Control': 'private, no-store',
  })
  headers.append('set-cookie', clear)
  return new Response(null, { status: 303, headers })
}
