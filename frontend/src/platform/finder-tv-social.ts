import { readPersonalStats, personalStatsOf } from './finder-personal-stats'
import {
  accountIdByEmail,
  accountLogin,
  resolvePerson,
  personStats,
  tvProfiles,
  type Engine,
} from '@filmes/engine'
import { LIST_ID, reply as json, viewRefusal } from './app-reply'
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

/** Perfil, Listas and Histórico keep the follower view (#2155). Estatísticas
 * use the active profile's Conta after the Casa's PIN check (#2367). */
export const TV_SOCIAL: Readonly<
  Record<'perfil' | 'lista' | 'estatisticas', Play>
> = {
  estatisticas: async (engine, token, { person, people, year = null }) => {
    if (
      !Array.isArray(people) ||
      people.length === 0 ||
      !people.every((p): p is string => typeof p === 'string') ||
      (year !== null &&
        (typeof year !== 'number' || !/^\d{4}$/.test(String(year))))
    )
      return json({ error: 'invalid_request' }, 400)
    const access = await engine.run(tvProfiles(token))
    if (access.exitCode !== 0) return json({ error: 'unauthorized' }, 401)
    const unlocked = access.output.profiles
      .filter((p) => !p.locked)
      .map((p) => p.person)
    if (
      typeof person !== 'string' ||
      !unlocked.includes(person) ||
      people.some((p) => !unlocked.includes(p))
    )
      return new Response(null, { status: 403 })
    const selected = [...new Set(people)]
    const viewer = await engine.run(resolvePerson(person))
    if (viewer.exitCode !== 0 || viewer.output.slug !== person)
      return new Response(null, { status: 403 })
    const email = viewer.output.email
    if (email) {
      const found = await engine.run(accountIdByEmail(email))
      if (found.exitCode === 0 && found.output) {
        const account = found.output
        const login = await engine.run(accountLogin(account))
        if (login.exitCode === 0 && login.output?.person === person) {
          const scoped: Engine = {
            run: (effect, options) =>
              engine.run(effect, { ...options, account, owner: person }),
            dispose: engine.dispose,
          }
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
      }
    }
    // A profile without a Conta can read only its own history.
    if (selected.length !== 1 || selected[0] !== person)
      return new Response(null, { status: 403 })
    const result = await engine.run(
      personStats({ person, period: year === null ? 'all' : { year } }),
      { owner: person },
    )
    return result.exitCode === 0
      ? json({
          ...personalStatsOf(result.output, year),
          name: viewer.output.name,
        })
      : json({ error: 'unavailable' }, 503)
  },

  perfil: async (engine, token, { person }) => {
    const shown = await shownProfile(engine, token, person)
    if (typeof shown !== 'string') return shown
    const [profile, history] = await Promise.all([
      profilePage(engine, shown, shown, 'follower'),
      historyPage(engine, shown, shown, undefined, 'follower'),
    ])
    return answer(profile) ?? answer(history) ?? json({ profile, history })
  },
  lista: async (engine, token, { person, id }) => {
    if (typeof id !== 'string' || !LIST_ID.test(id))
      return json({ error: 'invalid_request' }, 400)
    const shown = await shownProfile(engine, token, person)
    if (typeof shown !== 'string') return shown
    const list = await publicList(engine, shown, id, null)
    return answer(list) ?? json(list)
  },
}
