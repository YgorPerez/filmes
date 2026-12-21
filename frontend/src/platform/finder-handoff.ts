// Continuar no app (#2571): where a browser stopped in a film or Episode, held on the server
// for 30 minutes so the Finder Android player can take it once. Held in memory, as pending TV
// pairings are: a restart forgets them, and the browser asks for a new one. The launch link
// carries only the opaque id; the media link and every credential stay out of it.
import { randomBytes } from 'node:crypto'
import { reply } from './app-reply'

const HANDOFF_LIFETIME_MS = 30 * 60_000
/** Unused continuations past this many make room by dropping the oldest. */
const HELD_LIMIT = 1000
const HANDOFF_ID = /^[\w-]{32}$/
const LANGUAGE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i

/** What the native player restores: the intended audio (not the fallback the browser fell
 * back to), the position in ms, the pause and the Subtitle choice, `null` for off. */
export type HandoffPlace = {
  film: string
  season?: number
  episode?: number
  episodeId?: string
  audio?: string
  position: number
  paused: boolean
  subtitles: string | null
}

type Binding = { household: string; person: string }
type Held = Binding & { place: HandoffPlace; expires: number; taking: boolean }

const counted = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const titleId = (id: unknown): id is string =>
  typeof id === 'string' && /^tt\d{7,10}$/.test(id)
const language = (code: unknown): code is string =>
  typeof code === 'string' && LANGUAGE.test(code)

function episodeOf({ season, episode, episodeId }: Record<string, unknown>) {
  if ([season, episode, episodeId].every((v) => v === undefined)) return {}
  if (!counted(season) || !counted(episode) || !titleId(episodeId)) return null
  return { season, episode, episodeId }
}

/** The place of a target `tvPosition` reads: the Episode with its ids, or the film alone. */
export function handoffTarget(place: HandoffPlace) {
  const { season, episode, episodeId } = place
  return season === undefined ||
    episode === undefined ||
    episodeId === undefined
    ? undefined
    : { season, number: episode, episode: episodeId }
}

/** The place a browser sends, or null when any part of it is malformed. */
export function readPlace(body: Record<string, unknown>): HandoffPlace | null {
  const { film, audio, position, paused, subtitles } = body
  const episode = episodeOf(body)
  if (!titleId(film) || !episode) return null
  if (audio !== undefined && !language(audio)) return null
  if (typeof position !== 'number' || !Number.isSafeInteger(position))
    return null
  if (position < 0 || typeof paused !== 'boolean') return null
  if (subtitles !== null && !language(subtitles)) return null
  return {
    film,
    ...episode,
    ...(audio !== undefined && { audio }),
    position,
    paused,
    subtitles,
  }
}

/** Why this device and profile may not take the continuation now, or null. */
function refusal(entry: Held, binding: Binding) {
  if (entry.household !== binding.household)
    return reply({ error: 'other_household' }, 403)
  if (entry.person !== binding.person)
    return reply({ error: 'other_profile', person: entry.person }, 403)
  return entry.taking ? reply({ error: 'busy' }, 409) : null
}

export function continuations(now: () => number) {
  const held = new Map<string, Held>()
  function prune() {
    const time = now()
    for (const [id, entry] of held) if (entry.expires <= time) held.delete(id)
  }
  return {
    /** A new continuation for this Casa and profile; each tap asks for its own. */
    issue(binding: Binding, place: HandoffPlace) {
      prune()
      const oldest = held.keys().next().value
      if (oldest !== undefined && held.size >= HELD_LIMIT) held.delete(oldest)
      const id = randomBytes(24).toString('base64url')
      const expires = now() + HANDOFF_LIFETIME_MS
      held.set(id, { ...binding, place, expires, taking: false })
      return reply({ handoff: id, expiresAt: new Date(expires).toISOString() })
    },
    /** The place, once, to the device of the same Casa on the same profile, after [recheck]
     * (its refusal, or null) confirms the access still holds. A refusal keeps the
     * continuation for the right profile; a second taker while one checks is turned away. */
    async take(
      id: unknown,
      binding: Binding,
      recheck: (place: HandoffPlace) => Promise<Response | null>,
    ) {
      if (typeof id !== 'string' || !HANDOFF_ID.test(id))
        return reply({ error: 'invalid_request' }, 400)
      prune()
      const entry = held.get(id)
      if (!entry) return reply({ error: 'expired' }, 404)
      const turnedAway = refusal(entry, binding)
      if (turnedAway) return turnedAway
      entry.taking = true
      const refused = await recheck(entry.place).catch(() =>
        reply({ error: 'unavailable' }, 503),
      )
      entry.taking = false
      if (refused) return refused
      if (held.get(id) !== entry || entry.expires <= now())
        return reply({ error: 'expired' }, 404)
      held.delete(id)
      return reply(entry.place)
    },
  }
}
