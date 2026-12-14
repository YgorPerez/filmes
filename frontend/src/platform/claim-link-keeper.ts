import type { ClaimKeeperActionCommand } from '#/content/people-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// The keeper's side of the Link de reivindicação (#521): her page under
// the Pessoa's (`/pessoas/<slug>/entregar`) and its form, which makes a new
// link or revokes the live one. As the request's Conta: only a keeper of
// the Pessoa finds her. Server only.

import {
  claimLinkState,
  createClaimLink,
  resolvePerson,
  revokeClaimLinks,
  type ClaimLinkState,
  type Engine,
} from '@filmes/engine'
import {
  claimKeeperPath,
  type ClaimKeeperNotice,
} from '#/content/claim-link-address'
import { claimAddress, signed } from './claim-link'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import { serverEnv } from './server-env'

/** What the keeper's page shows: the Pessoa's name and her link's state;
 * `'unknown'` when the Conta does not keep her, null when the engine
 * failed. */
export type ClaimKeeperPage = {
  name: string
  state: ClaimLinkState
  /** The address of the link just made, shown once. */
  address: string | null
}

export async function claimKeeperPage(
  person: string,
  engine: Engine,
  fresh: { chave?: string; origin?: string } = {},
): Promise<ClaimKeeperPage | 'unknown' | null> {
  const found = await engine.run(resolvePerson(person))
  if (found.exitCode !== 0) {
    if (found.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(found)
    return null
  }
  const state = await engine.run(claimLinkState(found.output.slug))
  const { chave, origin } = fresh
  if (state.exitCode === 0)
    return {
      name: found.output.name,
      state: state.output,
      address: chave && origin ? claimAddress(chave, origin) : null,
    }
  logEngineError(state)
  return null
}

/** `POST /pessoas/<slug>/entregar`: `criar` makes a new link (the one
 * before stops working) and goes back with its address in the query, shown
 * once; `revogar` revokes the live one. Only a Dono, only a form of this
 * site. */
export async function claimKeeperAction(
  request: ClaimKeeperActionCommand,
  person: string,
  owner: Owner | null,
  engine: Engine,
  site: { origin: string | undefined; database: string },
): Promise<Result> {
  const poster = authorize(request, owner, site.origin)
  if (isResult(poster)) return poster
  const action = request.data.action
  const back = (query: Record<string, string>) =>
    destination(claimKeeperPath(person, query))
  if (action === 'revogar') {
    const done = await engine.run(revokeClaimLinks({ person }))
    return done.exitCode === 0
      ? back({ feito: 'revogado' satisfies ClaimKeeperNotice })
      : refused(done, back)
  }
  if (action !== 'criar') return back({ erro: 'pedido' })
  const made = await engine.run(createClaimLink({ person }))
  if (made.exitCode !== 0) return refused(made, back)
  const chave = signed(made.output.token, site.database)
  if (chave === null) return back({ erro: 'indisponivel' })
  return back({ feito: 'criado' satisfies ClaimKeeperNotice, chave })
}

function refused(
  outcome: Parameters<typeof failureOf>[0],
  back: (query: Record<string, string>) => Result,
) {
  if (outcome.output.error.code === 'unknown_person')
    return destination('/pessoas?erro=pessoa')
  if (outcome.output.error.code === 'invalid_usage')
    return back({ erro: 'dono' })
  logEngineError(outcome)
  return back({ erro: failureOf(outcome) })
}

/** The keeper's page for the app. */
export const appClaimKeeperPage = (person: string, chave?: string) =>
  claimKeeperPage(person, appEngine(), {
    chave,
    origin: serverEnv().APP_ORIGIN,
  })

/** The keeper's form route for the app. */
export const serveClaimKeeperAction = async (
  request: ClaimKeeperActionCommand,
  person: string,
) => {
  const { owner, origin } = await identity(request.http)
  return claimKeeperAction(request, person, owner, appEngine(), {
    origin,
    database: serverEnv().AUTH_DATABASE_PATH,
  })
}
