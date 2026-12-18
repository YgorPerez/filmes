import type { Engine } from '@filmes/engine'
import { historyPage, profilePage, publicList } from './lists'

// Você on the TV (#2155, map #2146): a Casa's TV shows the profile she
// chose her own Perfil as her followers see it ("Como os outros me veem"),
// with her public Listas and Histórico, through the same builders as the
// site's `/u/<handle>` and `/u/<handle>/lista/<id>`. Nothing private: the
// TV is shared, and it holds the Casa's token, not her Conta. Server only.

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })

/** What the site's builder answered: what no follower sees is a 404. */
const page = <T>(built: T | 'unknown' | null) =>
  built === 'unknown'
    ? reply({ error: 'not_found' }, 404)
    : built === null
      ? reply({ error: 'unavailable' }, 503)
      : reply(built)

/** Her Perfil as her followers see it, and the first page of her Histórico
 * when they see it. */
export async function tvProfileView(engine: Engine, person: string) {
  const [profile, history] = await Promise.all([
    profilePage(engine, person, person, 'follower'),
    historyPage(engine, person, person, undefined, 'follower'),
  ])
  if (profile === 'unknown' || profile === null) return page(profile)
  return reply({
    ...profile,
    history: typeof history === 'object' ? history : null,
  })
}

/** One of her Listas, as anyone sees it on the site: a private one is the
 * same 404 as one that does not exist. */
export async function tvListView(
  engine: Engine,
  person: string,
  body: Record<string, unknown>,
) {
  const { id } = body
  if (typeof id !== 'string' || !/^[0-9a-f]{10}$/.test(id))
    return reply({ error: 'invalid_request' }, 400)
  return page(await publicList(engine, person, id, null))
}
