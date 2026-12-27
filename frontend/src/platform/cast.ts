// What an old Chromecast plays for a signed-in browser (#4029, ADR 0014, "The Cast receiver"). It has no login and is
// no device of the Casa: the site asks for a code for one title, the Cast channel takes it to the receiver, and the
// receiver trades it, once, for a grant in an HttpOnly cookie. The grant does what `WITH_GRANT` lists, for that title,
// that Casa and whoever had the profile open, and every request asks again whether the login is in, the profile stands
// and its Pessoa is in the Casa. This is the only file that reads the cookie and the table. Server only.
import { castProfile, type OpenedProfile, PIN_PROOF_MS } from '@filmes/engine'
import { randomBytes } from 'node:crypto'
import { CAST_RECEIVER } from '#/content/cast'
import { invalid, missing, reply, unavailable } from './app-reply'
import { appEngine } from './engine'
import { logEngineError } from './engine-log'
import {
  authFromEnvironment,
  currentActor,
  currentProfile,
  type Owner,
} from './owners'
import type { HandedProfile } from './profile-session'
import { readCookie, serverEnv, tokenHash } from './server-env'

/** What the receiver says it is, in `X-Finder-Device`. */
export const isCastReceiver = (request: Pick<Request, 'headers'>) =>
  request.headers.get('x-finder-device') === CAST_RECEIVER

const CODE_MS = 2 * 60_000
/** No longer than the proof of a PIN, which it may stand on. */
const GRANT_MS = PIN_PROOF_MS
/** The last place is on its way when the sender hears that the session ended. */
const LAST_PLACE_MS = 30_000
/** Of one login. The oldest gives its place. */
const MOST = 8

/** All the receiver asks with the grant. */
const WITH_GRANT = new Set([
  'resolver',
  'posicao',
  'assistida',
  'legendas',
  'conversao',
  'desfecho',
])
const TRADE = 'receber'
const LEAVE = 'sair'

const secure = (origin: string) => origin.startsWith('https://')
const cookieName = (origin: string) =>
  secure(origin) ? '__Host-cast' : 'local-cast'
const setCookie = (origin: string, token: string, seconds = GRANT_MS / 1000) =>
  `${cookieName(origin)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure(origin) ? '; Secure' : ''}`

const secret = () => randomBytes(32).toString('base64url')
const forbidden = () => reply({ error: 'forbidden' }, 403)
const ended = () => reply({ error: 'unauthorized' }, 401)

type Grant = HandedProfile & {
  household: string
  membership: string
  film: string
}
type Row = Record<string, unknown> | undefined
const grantOf = (row: Row): Grant | null =>
  row
    ? {
        session: String(row.session_hash),
        account: String(row.account),
        opened: JSON.parse(String(row.profile)) as OpenedProfile,
        household: String(row.household),
        membership: String(row.membership),
        film: String(row.film),
      }
    : null

/** A code for the title the site plays, or the word that the Cast session of
 * one ended. */
export async function serveCastSender(request: Request): Promise<Response> {
  const { APP_ORIGIN: origin, FILMES_CAST_RECEIVER: receiver } = serverEnv()
  if (!receiver) return missing()
  if (
    !origin ||
    request.headers.get('origin') !== origin ||
    request.method !== 'POST' ||
    request.headers.has('authorization')
  )
    return forbidden()
  const owner = await currentActor(request)
  const auth = authFromEnvironment()
  const handed =
    owner && auth.handedProfile(request, await currentProfile(request))
  if (!owner || !handed) return forbidden()
  const body = (await request.json().catch(() => null)) as Partial<
    Record<'end' | 'household' | 'film', unknown>
  > | null
  const { end, household, film } = body ?? {}
  using db = auth.database()
  const now = Date.now()
  if (typeof end === 'string') {
    db.prepare(
      'UPDATE cast_grants SET expires_at = min(expires_at, ?) WHERE code_hash = ? AND session_hash = ?',
    ).run(now + LAST_PLACE_MS, tokenHash(end), handed.session)
    return reply({ ended: true })
  }
  if (
    typeof household !== 'string' ||
    !/^[a-z0-9-]+$/.test(household) ||
    typeof film !== 'string' ||
    !/^tt\d{7,10}$/.test(film)
  )
    return invalid()
  const found = await appEngine().run(castProfile(household), {
    owner: owner.person,
  })
  if (found.exitCode !== 0) {
    if (found.output.error.code === 'unknown_household') return forbidden()
    logEngineError(found)
    return unavailable()
  }
  const code = secret()
  db.prepare('DELETE FROM cast_grants WHERE expires_at <= ?').run(now)
  db.prepare(
    `DELETE FROM cast_grants WHERE session_hash = ?1 AND rowid NOT IN
      (SELECT rowid FROM cast_grants WHERE session_hash = ?1 ORDER BY rowid DESC LIMIT ${MOST - 1})`,
  ).run(handed.session)
  db.prepare(
    `INSERT INTO cast_grants (code_hash, session_hash, account, profile, household, membership, film, expires_at, ends_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    tokenHash(code),
    handed.session,
    handed.account,
    JSON.stringify(handed.opened),
    household,
    found.output.membership,
    film,
    now + CODE_MS,
    handed.until,
  )
  return reply({ code })
}

/** Whoever the grant plays for, with the Casa as the receiver needs it, or the
 * refusal. The rest of the request runs as them. */
async function standing(grant: Grant | null) {
  const owner = grant && (await authFromEnvironment().stillHanded(grant))
  if (owner === 'unavailable') return unavailable()
  if (!owner) return ended()
  const found = await appEngine().run(castProfile(grant.household), {
    owner: owner.person,
  })
  if (found.exitCode !== 0) {
    if (found.output.error.code === 'unknown_household') return ended()
    logEngineError(found)
    return unavailable()
  }
  return found.output.membership === grant.membership
    ? { owner, casa: found.output.casa }
    : ended()
}

async function trade(code: unknown, origin: string) {
  if (typeof code !== 'string') return invalid()
  const token = secret()
  const now = Date.now()
  using db = authFromEnvironment().database()
  const grant = grantOf(
    db
      .prepare(
        `UPDATE cast_grants SET grant_hash = ?, expires_at = min(?, coalesce(ends_at, ?))
         WHERE code_hash = ? AND grant_hash IS NULL AND expires_at > ? RETURNING *`,
      )
      .get(
        tokenHash(token),
        now + GRANT_MS,
        now + GRANT_MS,
        tokenHash(code),
        now,
      ),
  )
  const known = await standing(grant)
  if (known instanceof Response) return known
  const answer = reply(known.casa)
  answer.headers.append('set-cookie', setCookie(origin, token))
  return answer
}

type Body = Record<string, unknown>
const only = (value: unknown, person: string) =>
  Array.isArray(value) && value.length === 1 && value[0] === person
const nobodyElse = (value: unknown, person: string) =>
  value === undefined || value === person

/** Whether `body` is of the title and of whom the grant is for. */
function covers({ household, film, opened: { person } }: Grant, body: Body) {
  const viewers = body.viewers as { person?: unknown }[] | undefined
  return (
    body.household === household &&
    body.film === film &&
    only(body.attendees, person) &&
    nobodyElse(body.chooser, person) &&
    nobodyElse(body.person, person) &&
    (viewers === undefined ||
      (Array.isArray(viewers) &&
        viewers.length === 1 &&
        viewers[0]?.person === person))
  )
}

/** A request marked as the receiver's. `play` answers what a signed-in
 * browser asks to play, as `owner`. */
export async function serveCastReceiver(
  request: Request,
  action: string,
  play: (body: Body, owner: Owner) => Promise<Response>,
): Promise<Response> {
  const { APP_ORIGIN: origin } = serverEnv()
  if (
    !origin ||
    request.headers.get('origin') !== origin ||
    request.method !== 'POST' ||
    !(WITH_GRANT.has(action) || action === TRADE || action === LEAVE)
  )
    return forbidden()
  const body: unknown = await request.json().catch(() => null)
  if (typeof body !== 'object' || body === null) return invalid()
  const asked = body as Body
  if (action === TRADE) return trade(asked.code, origin)
  const token = readCookie(request, cookieName(origin))
  if (!token) return ended()
  using db = authFromEnvironment().database()
  if (action === LEAVE) {
    db.prepare('DELETE FROM cast_grants WHERE grant_hash = ?').run(
      tokenHash(token),
    )
    const answer = reply({ left: true })
    answer.headers.append('set-cookie', setCookie(origin, '', 0))
    return answer
  }
  const grant = grantOf(
    db
      .prepare(
        'SELECT * FROM cast_grants WHERE grant_hash = ? AND expires_at > ?',
      )
      .get(tokenHash(token), Date.now()),
  )
  const known = await standing(grant)
  if (known instanceof Response) return known
  // It names nothing: the server only counts it, or takes its kind of TV out of
  // "em teste" (#4028).
  if (action === 'desfecho')
    return [undefined, CAST_RECEIVER].includes(
      asked.finished as string | undefined,
    )
      ? play(asked, known.owner)
      : forbidden()
  if (!covers(grant!, asked)) return forbidden()
  if (action !== 'posicao') return play(asked, known.owner)
  // A signed-in browser says `person` alone.
  const { attendees: _, ...place } = asked
  return play({ ...place, person: known.owner.person }, known.owner)
}
