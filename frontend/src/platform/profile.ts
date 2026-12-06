// The Perfil (#594, map #459): what `/u/<handle>` shows anyone, through
// the Visibilidade of the engine (`publicProfile`, `diaryList`), and the
// switch on Meu gosto that opens or closes hers (`setProfilePublic`). A
// closed Perfil, a Pessoa without her own Conta and an unknown handle are
// the same 404. Server only.

import {
  DIARY_PAGE_SIZE,
  diaryList,
  listsOf,
  publicProfile,
  setProfilePublic,
  type DiaryList,
  type Engine,
  type FilmListJson,
  type PublicProfile,
} from '@filmes/engine'
import type { ProfileNotice } from '#/content/profile'
import { appEngine, logEngineError } from './engine'
import { appPoster, formPoster, seeOther } from './form-post'
import type { Owner } from './owners'

/** What `/u/<handle>` shows: the Perfil, a page of the Diário, with how
 * many pages there are, and her Listas (#596). */
export type ProfilePage = {
  profile: PublicProfile
  diary: DiaryList & { pages: number }
  lists: readonly FilmListJson[]
}

/** The Perfil at `handle` as `viewer` sees it; `'unknown'` where she has
 * none for him, null when the engine cannot run. */
export async function profilePage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  page: number,
  pageSize = DIARY_PAGE_SIZE,
): Promise<ProfilePage | 'unknown' | null> {
  const profile = await engine.run(publicProfile({ handle, viewer }))
  if (profile.exitCode !== 0) {
    if (profile.output.error.code === 'not_found') return 'unknown'
    logEngineError(profile)
    return null
  }
  const [diary, lists] = await Promise.all([
    engine.run(diaryList({ handle, viewer, page, pageSize })),
    engine.run(listsOf({ handle, viewer })),
  ])
  if (diary.exitCode !== 0) {
    logEngineError(diary)
    return null
  }
  if (lists.exitCode !== 0) {
    logEngineError(lists)
    return null
  }
  return {
    profile: profile.output,
    diary: {
      ...diary.output,
      pages: Math.max(1, Math.ceil(diary.output.total / pageSize)),
    },
    lists: lists.output.lists,
  }
}

/** Her Perfil as Meu gosto's switch shows it; null while she has no Conta
 * (a Dono from before the sign-up), who has no Perfil to open. */
export async function profileSwitch(
  engine: Engine,
  owner: Owner,
): Promise<{ handle: string; public: boolean } | null> {
  const outcome = await engine.run(
    publicProfile({ handle: owner.person, viewer: owner.person }),
    { owner: owner.person },
  )
  if (outcome.exitCode !== 0) return null
  return { handle: outcome.output.handle, public: outcome.output.public }
}

const back = (notice: ProfileNotice) =>
  seeOther(`/meu-gosto?perfil=${notice}#perfil`)

/** The switch's POST: `publico=sim` opens her Perfil, `publico=nao` closes
 * it. Only her own: the engine refuses anyone else's. */
export async function profileAction(
  request: Request,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const value = (await request.formData()).get('publico')
  if (value !== 'sim' && value !== 'nao') return back('falha')
  const outcome = await engine.run(
    setProfilePublic({
      person: poster.person,
      public: value === 'sim',
      author: { name: poster.name, email: poster.email },
    }),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return back('falha')
  }
  return back(value === 'sim' ? 'aberto' : 'fechado')
}

/** The switch's route for the app. */
export const serveProfileSwitch = async (request: Request) => {
  const { owner, origin } = await appPoster(request)
  return profileAction(request, owner, appEngine(), origin)
}

/** `/u/<handle>` for the app, as the logged-in Pessoa sees it. */
export const appProfilePage = (
  handle: string,
  viewer: string | null,
  page: number,
) => profilePage(appEngine(), handle, viewer, page)

/** Meu gosto's switch for the app. */
export const appProfileSwitch = (owner: Owner) =>
  profileSwitch(appEngine(), owner)
