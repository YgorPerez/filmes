// What an old Chromecast plays for a signed-in browser (#4029, ADR 0014, "The Cast receiver"). It has no login and is
// no device of the Casa: the site asks for a code for one title, the Cast channel takes it to the receiver, and the
// receiver trades it, once, for a grant in an HttpOnly cookie. The grant does what `WITH_GRANT` lists, for that title,
// that Casa and whoever had the profile open, and every request asks again whether the login is in, the profile stands
// and its Pessoa is in the Casa. This is the only file that reads the cookie and the table. Server only.
import { type OpenedProfile, PIN_PROOF_MS } from '@filmes/engine'
import { randomBytes } from 'node:crypto'
import { CAST_RECEIVER } from '#/content/cast'
import {
  authFromEnvironment,
  currentActor,
  currentProfile,
  type Owner,
} from './owners'
import { isFromPage, pageAnswer, pageCookie, refused } from './page-cookie'
import type { HandedProfile } from './profile-session'
import { serverEnv, tokenHash } from './server-env'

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

const COOKIE = pageCookie('cast', GRANT_MS / 1000)
const secret = () => randomBytes(32).toString('base64url')

/** The Casa as the receiver needs it, for the Pessoa who asks; `out` when she
 * is in none by that name, and `unavailable` when nobody could say. */
export type CastCasas = (
  household: string,
  person: string,
) => Promise<{ membership: string; casa: unknown } | 'out' | 'unavailable'>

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

type Body = Record<string, unknown>
const bodyOf = async (request: Request) => {
  const body: unknown = await request.json().catch(() => null)
  return typeof body === 'object' && body !== null ? (body as Body) : null
}

/** Whose code it is: the login that asks, with the profile it has open. */
type Sender = HandedProfile & { until: number | null }
async function senderOf(request: Request) {
  const { APP_ORIGIN: origin } = serverEnv()
  if (!isFromPage(request, origin) || request.headers.has('authorization'))
    return null
  const owner = await currentActor(request)
  const handed =
    owner &&
    authFromEnvironment().handedProfile(request, await currentProfile(request))
  return handed ? { owner, handed } : null
}

/** A new code, which takes the place of the oldest of too many. */
function issue(
  handed: Sender,
  {
    household,
    membership,
    film,
  }: Pick<Grant, 'household' | 'film' | 'membership'>,
) {
  const code = secret()
  const now = Date.now()
  using db = authFromEnvironment().database()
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
    membership,
    film,
    now + CODE_MS,
    handed.until,
  )
  return code
}

/** The Cast session of a code of this login ended: its grant has the time of
 * one last place. */
function end(code: string, session: string) {
  using db = authFromEnvironment().database()
  db.prepare(
    'UPDATE cast_grants SET expires_at = min(expires_at, ?) WHERE code_hash = ? AND session_hash = ?',
  ).run(Date.now() + LAST_PLACE_MS, tokenHash(code), session)
}

/** `value` when it is a text in this form. */
const formed = (value: unknown, form: RegExp) =>
  typeof value === 'string' && form.test(value) ? value : undefined

/** A code for the title the site plays, or the word that the Cast session of
 * one ended. */
export async function serveCastSender(
  request: Request,
  casas: CastCasas,
): Promise<Response> {
  if (!serverEnv().FILMES_CAST_RECEIVER) return refused('not_found')
  const sender = await senderOf(request)
  if (!sender) return refused('forbidden')
  const { owner, handed } = sender
  const body = (await bodyOf(request)) ?? {}
  if (typeof body.end === 'string') {
    end(body.end, handed.session)
    return pageAnswer({ ended: true })
  }
  const household = formed(body.household, /^[a-z0-9-]+$/)
  const film = formed(body.film, /^tt\d{7,10}$/)
  if (!household || !film) return refused('invalid_request')
  const found = await casas(household, owner.person)
  if (typeof found === 'string')
    return refused(found === 'out' ? 'forbidden' : found)
  const { membership } = found
  return pageAnswer({ code: issue(handed, { household, membership, film }) })
}

/** Whoever the grant plays for, with the Casa as the receiver needs it, or the
 * refusal. The rest of the request runs as them. */
async function standing(grant: Grant | null, casas: CastCasas) {
  const owner = grant && (await authFromEnvironment().stillHanded(grant))
  if (owner === 'unavailable') return refused('unavailable')
  if (!owner) return refused('unauthorized')
  const found = await casas(grant.household, owner.person)
  if (found === 'unavailable') return refused('unavailable')
  return found === 'out' || found.membership !== grant.membership
    ? refused('unauthorized')
    : { owner, casa: found.casa }
}

async function trade(code: unknown, origin: string, casas: CastCasas) {
  if (typeof code !== 'string') return refused('invalid_request')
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
  const known = await standing(grant, casas)
  return known instanceof Response
    ? known
    : pageAnswer(known.casa, COOKIE.set(origin, token))
}

const only = (value: unknown, person: string) =>
  Array.isArray(value) && value.length === 1 && value[0] === person
const nobodyElse = (value: unknown, person: string) =>
  value === undefined || value === person

const alone = (viewers: unknown, person: string) =>
  viewers === undefined ||
  (Array.isArray(viewers) &&
    viewers.length === 1 &&
    (viewers as { person?: unknown }[])[0]?.person === person)

/** Whether `body` is of the title and of whom the grant is for. */
const covers = ({ household, film, opened: { person } }: Grant, body: Body) =>
  body.household === household &&
  body.film === film &&
  only(body.attendees, person) &&
  nobodyElse(body.chooser, person) &&
  nobodyElse(body.person, person) &&
  alone(body.viewers, person)

/** The receiver is done with what the cookie holds. */
function leave(token: string, origin: string) {
  using db = authFromEnvironment().database()
  db.prepare('DELETE FROM cast_grants WHERE grant_hash = ?').run(
    tokenHash(token),
  )
  return pageAnswer({ left: true }, COOKIE.end(origin))
}
function held(token: string) {
  using db = authFromEnvironment().database()
  return grantOf(
    db
      .prepare(
        'SELECT * FROM cast_grants WHERE grant_hash = ? AND expires_at > ?',
      )
      .get(tokenHash(token), Date.now()),
  )
}

type Site = {
  casas: CastCasas
  /** Answers what a signed-in browser asks to play, as `owner`. */
  play: (body: Body, owner: Owner) => Promise<Response>
}

/** What the player asks with a grant that stands. */
async function played(
  grant: Grant,
  action: string,
  asked: Body,
  { owner, play }: { owner: Owner; play: Site['play'] },
) {
  // It names nothing: the server only counts it, or takes its kind of TV out of
  // "em teste" (#4028).
  if (action === 'desfecho')
    return asked.finished === undefined || asked.finished === CAST_RECEIVER
      ? play(asked, owner)
      : refused('forbidden')
  if (!covers(grant, asked)) return refused('forbidden')
  if (action !== 'posicao') return play(asked, owner)
  // A signed-in browser says `person` alone.
  const { attendees: _, ...place } = asked
  return play({ ...place, person: owner.person }, owner)
}

/** A request marked as the receiver's. */
export async function serveCastReceiver(
  request: Request,
  action: string,
  { casas, play }: Site,
): Promise<Response> {
  const { APP_ORIGIN: origin } = serverEnv()
  const known = WITH_GRANT.has(action) || action === TRADE || action === LEAVE
  if (!known || !isFromPage(request, origin)) return refused('forbidden')
  const asked = await bodyOf(request)
  if (!asked) return refused('invalid_request')
  if (action === TRADE) return trade(asked.code, origin, casas)
  const token = COOKIE.read(request, origin)
  if (!token) return refused('unauthorized')
  if (action === LEAVE) return leave(token, origin)
  const grant = held(token)
  const stands = await standing(grant, casas)
  return stands instanceof Response
    ? stands
    : played(grant!, action, asked, { owner: stands.owner, play })
}
