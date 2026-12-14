import type { FollowCommand } from '#/content/social-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
} from './form-post'
// Seguir on the Perfil (#599, map #459): whether the logged-in Pessoa
// follows the one at `/u/<handle>`, the button's POST (`follow`,
// `unfollow`, #597) and the pages of who follows a Perfil and whom it
// follows. What the engine gives went through the Visibilidade: a closed
// Perfil, a Pessoa without her own Conta and an unknown handle are the
// same 404. Server only.

import {
  followers,
  following,
  publicProfile,
  unfollow,
  follow,
  type Engine,
  type FollowList,
  type PublicProfile,
} from '@filmes/engine'
import type { FollowNotice } from '#/content/follows'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** Whether `owner` follows the Perfil at `handle`; null where the button
 * has no place: no one logged in, her own Perfil, or a Pessoa who cannot
 * follow (no Conta of her own). */
export async function followState(
  engine: Engine,
  handle: string,
  owner: Owner | null,
): Promise<{ following: boolean } | null> {
  if (owner === null || owner.person === handle) return null
  // Her own list, a page of 50 at a time, until the Perfil shows up.
  for (let page = 1; ; page++) {
    const list = await engine.run(
      following({ handle: owner.person, viewer: owner.person, page }),
      { owner: owner.person },
    )
    if (list.exitCode !== 0) {
      if (list.output.error.code !== 'not_found') logEngineError(list)
      return null
    }
    if (list.output.people.some((p) => p.handle === handle))
      return { following: true }
    if (!list.output.more) return { following: false }
  }
}

const back = (handle: string, notice: FollowNotice) =>
  destination(`/u/${encodeURIComponent(handle)}?seguir=${notice}`)

/** The button's POST: `acao=seguir` follows the Perfil at `handle`,
 * `acao=deixar` stops. */
export async function followAction(
  request: FollowCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
  handle: string,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const action = request.data.action
  if (action !== 'seguir' && action !== 'deixar') return back(handle, 'falha')
  const input = {
    handle,
    author: { name: poster.name, email: poster.email },
  }
  const outcome = await engine.run(
    action === 'seguir' ? follow(input) : unfollow(input),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code !== 'invalid_usage') logEngineError(outcome)
    return back(handle, 'falha')
  }
  return back(handle, action === 'seguir' ? 'seguindo' : 'deixou')
}

/** The button's route for the app. */
export const serveFollow = async (request: FollowCommand, handle: string) => {
  const { owner, origin } = await identity(request.http)
  return followAction(request, owner, appEngine(), origin, handle)
}

export type FollowSide = 'followers' | 'following'

/** `/u/<handle>/seguidores` or `/seguindo`: whose list it is and a page. */
export type FollowListPage = { profile: PublicProfile; list: FollowList }

/** A page of who follows the Perfil at `handle` (`followers`) or whom it
 * follows (`following`), as `viewer` sees it; `'unknown'` where she has no
 * Perfil for him, null when the engine cannot run. */
export async function followListPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  side: FollowSide,
  page: number,
): Promise<FollowListPage | 'unknown' | null> {
  const profile = await engine.run(publicProfile({ handle, viewer }))
  if (profile.exitCode !== 0) {
    if (profile.output.error.code === 'not_found') return 'unknown'
    logEngineError(profile)
    return null
  }
  const read = side === 'followers' ? followers : following
  const list = await engine.run(read({ handle, viewer, page }))
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  return { profile: profile.output, list: list.output }
}

/** The follow button of `/u/<handle>` for the app. */
export const appFollowState = (handle: string, owner: Owner | null) =>
  followState(appEngine(), handle, owner)

/** The follow lists for the app. */
export const appFollowListPage = (
  handle: string,
  viewer: string | null,
  side: FollowSide,
  page: number,
) => followListPage(appEngine(), handle, viewer, side, page)
