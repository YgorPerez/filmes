import { readPersonalStats, personalStatsOf } from './finder-personal-stats'
import { randomBytes } from 'node:crypto'
import {
  resolvePerson,
  personStats,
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

async function unlockedProfiles(
  engine: Engine,
  token: string,
  person: unknown,
  people: string[],
): Promise<{ person: string; unlocked: Set<string> } | Response> {
  const access = await engine.run(tvProfiles(token))
  if (access.exitCode !== 0) return json({ error: 'unauthorized' }, 401)
  const unlocked = new Set(
    access.output.profiles.filter((p) => !p.locked).map((p) => p.person),
  )
  if (
    typeof person !== 'string' ||
    !unlocked.has(person) ||
    people.some((p) => !unlocked.has(p))
  )
    return new Response(null, { status: 403 })

  return { person, unlocked }
}

async function profileEngine(
  engine: Engine,
  person: string,
  email: string | null | undefined,
): Promise<Engine | null> {
  if (!email) return null
  const found = await engine.run(accountIdByEmail(email))
  if (found.exitCode !== 0 || !found.output) return null
  const account = found.output
  const login = await engine.run(accountLogin(account))
  if (login.exitCode !== 0 || login.output?.person !== person) return null
  return {
    run: (effect, options) =>
      engine.run(effect, { ...options, account, owner: person }),
    dispose: engine.dispose,
  }
}

async function ownStats(
  engine: Engine,
  person: string,
  name: string,
  selected: string[],
  year: number | null,
) {
  // A profile without a Conta can read only its own history.
  if (selected.length !== 1 || selected[0] !== person)
    return new Response(null, { status: 403 })
  const result = await engine.run(
    personStats({ person, period: year === null ? 'all' : { year } }),
    { owner: person },
  )
  return result.exitCode === 0
    ? json({ ...personalStatsOf(result.output, year), name })
    : json({ error: 'unavailable' }, 503)
}

function validSelection(people: unknown): people is string[] {
  return (
    Array.isArray(people) &&
    people.length > 0 &&
    people.every((p) => typeof p === 'string')
  )
}

function validYear(year: unknown): year is number | null {
  return (
    year === null || (typeof year === 'number' && /^\d{4}$/.test(String(year)))
  )
}

const answer = viewRefusal

/** Only the preview uses follower visibility. Personal shortcuts and statistics require unlocked profiles. */
export const TV_SOCIAL: Readonly<
  Record<'perfil' | 'lista' | 'estatisticas' | 'amigos', Play>
> = {
  amigos: friends,
  estatisticas: async (
    engine,
    token,
    { person: active, people, year = null },
  ) => {
    if (!validSelection(people) || !validYear(year))
      return json({ error: 'invalid_request' }, 400)
    const access = await unlockedProfiles(engine, token, active, people)
    if (access instanceof Response) return access
    const { person, unlocked } = access
    const selected = [...new Set(people)]
    const viewer = await engine.run(resolvePerson(person))
    if (viewer.exitCode !== 0 || viewer.output.slug !== person)
      return new Response(null, { status: 403 })
    const scoped = await profileEngine(engine, person, viewer.output.email)
    if (scoped) {
      const stats = await readPersonalStats(
        scoped,
        person,
        year,
        selected.join(','),
        unlocked,
      )
      if (stats === 'unknown') return new Response(null, { status: 403 })
      return stats ? json(stats) : json({ error: 'unavailable' }, 503)
    }
    return ownStats(engine, person, viewer.output.name, selected, year)
  },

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
