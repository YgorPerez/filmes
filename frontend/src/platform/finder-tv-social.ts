import { randomBytes } from 'node:crypto'
import {
  tvProfiles,
  type Engine,
  accountIdByEmail,
  accountLogin,
  personByLoginSlug,
} from '@filmes/engine'
import { SOCIAL_READERS, runSocialAction } from './finder-social'
import { asHolder, cursorsOf } from './finder-cursors'
import {
  invalid,
  unavailable,
  LIST_ID,
  reply as json,
  viewRefusal,
} from './app-reply'
import { historyPage, profilePage, publicList } from './lists'

/** A paired TV's operation: its Casa token and the body it posted. */
type Play = (
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) => Promise<Response>

/** The Casa's profile the TV may show, or the answer that refuses it: a
 * profile outside the Casa is a bad request, a locked one waits for its PIN. */
async function shownProfile(
  engine: Engine,
  token: string,
  person: unknown,
): Promise<string | Response> {
  if (typeof person !== 'string') return json({ error: 'invalid_request' }, 400)
  const access = await engine.run(tvProfiles(token))
  if (access.exitCode !== 0)
    return json(
      { error: 'unauthorized' },
      access.output.error.code === 'invalid_usage' ? 400 : 401,
    )
  const profile = access.output.profiles.find((p) => p.person === person)
  if (!profile) return json({ error: 'invalid_request' }, 400)
  if (profile.locked) return new Response(null, { status: 403 })
  return person
}

const answer = viewRefusal

/** Her Perfil, Listas and Histórico on the Casa's TV (#2155): the preview defaults
 * to follower visibility. Personal shortcuts require an unlocked Casa profile. */
export const TV_SOCIAL: Readonly<Record<'perfil' | 'lista' | 'amigos', Play>> =
  {
    amigos: friends,
    perfil: async (engine, token, { person, personal }) => {
      const shown = await shownProfile(engine, token, person)
      if (typeof shown !== 'string') return shown
      const as = personal === true ? 'self' : 'follower'
      const [profile, history] = await Promise.all([
        profilePage(engine, shown, shown, as),
        historyPage(engine, shown, shown, undefined, as),
      ])
      return answer(profile) ?? answer(history) ?? json({ profile, history })
    },
    lista: async (engine, token, { person, id, personal }) => {
      if (typeof id !== 'string' || !LIST_ID.test(id))
        return json({ error: 'invalid_request' }, 400)
      const shown = await shownProfile(engine, token, person)
      if (typeof shown !== 'string') return shown
      const list = await publicList(
        engine,
        shown,
        id,
        personal === true ? shown : null,
      )
      return answer(list) ?? json(list)
    },
  }

// Cursors belong to this server process and are bound to the selected account.
let cursorKey: Uint8Array | undefined
const denied = () => json({ error: 'forbidden' }, 403)

async function friends(
  engine: Engine,
  token: string,
  { person, op, path, query, body }: Record<string, unknown>,
) {
  const shown = await shownProfile(engine, token, person)
  if (typeof shown !== 'string') return shown
  // Never borrow the pairing owner or a keeper for an accountless profile.
  const login = await engine.run(personByLoginSlug(shown))
  if (login.exitCode !== 0) return unavailable()
  if (!login.output) return denied()
  const found = await engine.run(accountIdByEmail(login.output.email))
  if (found.exitCode !== 0) return unavailable()
  const account = found.output
  if (!account) return denied()
  const self = await engine.run(accountLogin(account))
  if (self.exitCode !== 0) return unavailable()
  if (self.output?.person !== shown) return denied()
  cursorKey ??= randomBytes(32)
  const caller = {
    account,
    owner: self.output,
    ...cursorsOf(cursorKey, account),
  }
  const as = asHolder(engine, caller)
  if (op === 'agir' && (path === 'seguir' || path === 'bloquear'))
    return runSocialAction(path, body, as, caller.owner)
  if (
    op !== 'ler' ||
    typeof path !== 'string' ||
    !Object.hasOwn(SOCIAL_READERS, path)
  )
    return invalid()
  const url = new URL('https://finder.invalid/')
  if (query !== undefined) {
    if (!query || typeof query !== 'object' || Array.isArray(query))
      return invalid()
    for (const [key, value] of Object.entries(query)) {
      if (typeof value !== 'string') return invalid()
      url.searchParams.set(key, value)
    }
  }
  return SOCIAL_READERS[path as keyof typeof SOCIAL_READERS](url, as, caller)
}
