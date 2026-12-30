// What an old Chromecast plays for a browser that is in, by a login or by the Casa's password (#4029, #4068, ADR 0014, "The Cast receiver"). It has no login and is
// no device of the Casa: the site asks for a code for one title, the Cast channel takes it to the receiver, and the
// receiver trades it, once, for a grant in an HttpOnly cookie. The grant does what `WITH_GRANT` lists, for that title,
// that Casa and whoever had the profile open, and every request asks again whether the login is in, the profile stands
// and its Pessoa is in the Casa. This is the only file that reads the cookie and the table. Server only.
import { type OpenedProfile, PIN_PROOF_MS } from '@filmes/engine'
import { randomBytes } from 'node:crypto'
import type { PlaybackPreferences } from '@filmes/finder/settings'
import type { TvTitle } from '@filmes/finder/live'
import { bindCastVideo } from '../../server/video-proxy'
import { CAST_RECEIVER } from '#/content/cast'
import { firstCastRequest, playId } from '#/ui/tv-page/request'
import {
  dropEarly,
  dropEarlyOf,
  earlyPlay,
  type Found,
  startEarly,
  takeEarly,
} from './cast-early'
import {
  authFromEnvironment,
  currentActor,
  currentProfile,
  type Owner,
} from './owners'
import { isFromPage, pageAnswer, pageCookie, refused } from './page-cookie'
import type { HandedProfile } from './profile-session'
import { serverFailed } from './server-failures'
import {
  type AuthDatabase,
  openAuthDatabase,
  serverEnv,
  tokenHash,
  withRequestScope,
} from './server-env'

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

/** The grants of a login go with it, in its database. A Casa's browser is in
 * memory (`shared-browsers.ts`), and so are its own: a restart ends both. */
let ofCasas: AuthDatabase | undefined
function memory() {
  if (ofCasas) return ofCasas
  ofCasas = openAuthDatabase(':memory:')
  // `session_hash` is of no login there.
  ofCasas.exec('PRAGMA foreign_keys = OFF')
  return ofCasas
}
function within<A>(casa: true | undefined, task: (db: AuthDatabase) => A): A {
  if (casa) return task(memory())
  using db = authFromEnvironment().database()
  return task(db)
}
/** The grant `read` finds, of a login or of a Casa's browser. */
const found = (read: (db: AuthDatabase) => Row) =>
  grantOf(within(undefined, read)) ?? grantOf(within(true, read), true)

const COOKIE = pageCookie('cast', GRANT_MS / 1000)
const secret = () => randomBytes(32).toString('base64url')

/** The Casa as the receiver needs it, for the Pessoa who asks; `out` when she
 * is in none by that name, and `unavailable` when nobody could say. */
export type CastCasas = (
  household: string,
  person: string,
) => Promise<
  | {
      membership: string
      casa: {
        playback: boolean
        playbackTerms?: { pending: readonly string[] }
        profiles: readonly {
          person: string
          playbackProfile: PlaybackPreferences
        }[]
      }
    }
  | 'out'
  | 'unavailable'
>

type Grant = HandedProfile & {
  household: string
  membership: string
  film: string
  /** The hash of the code it came from. */
  code: string
}
type Row = Record<string, unknown> | undefined
const grantOf = (row: Row, casa?: true): Grant | null =>
  row
    ? {
        ...(casa && { casa }),
        session: String(row.session_hash),
        account: String(row.account),
        opened: JSON.parse(String(row.profile)) as OpenedProfile,
        household: String(row.household),
        membership: String(row.membership),
        film: String(row.film),
        code: String(row.code_hash),
      }
    : null

type Body = Record<string, unknown>
const isObject = (value: unknown): value is Body =>
  typeof value === 'object' && value !== null
const bodyOf = async (request: Request) => {
  const body: unknown = await request.json().catch(() => null)
  return isObject(body) ? body : null
}

/** Whose code it is: the browser that asks, with the profile it has open. */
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
type Titled = Pick<Grant, 'household' | 'film' | 'membership'>
function issue(handed: Sender, titled: Titled) {
  const code = secret()
  within(handed.casa, (db) => keepCode(db, tokenHash(code), handed, titled))
  dropEarlyOf(handed.session)
  return code
}

function keepCode(
  db: AuthDatabase,
  hash: string,
  handed: Sender,
  { household, membership, film }: Titled,
) {
  const now = Date.now()
  db.prepare('DELETE FROM cast_grants WHERE expires_at <= ?').run(now)
  db.prepare(
    `DELETE FROM cast_grants WHERE session_hash = ?1 AND rowid NOT IN
      (SELECT rowid FROM cast_grants WHERE session_hash = ?1 ORDER BY rowid DESC LIMIT ${MOST - 1})`,
  ).run(handed.session)
  db.prepare(
    `INSERT INTO cast_grants (code_hash, session_hash, account, profile, household, membership, film, expires_at, ends_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    hash,
    handed.session,
    handed.account,
    JSON.stringify(handed.opened),
    household,
    membership,
    film,
    now + CODE_MS,
    handed.until,
  )
}

/** The Cast session of a code of this browser ended: its grant has the time of
 * one last place. */
function end(code: string, { casa, session }: Sender) {
  dropEarly(tokenHash(code), session)
  dropMedia(tokenHash(code), session)
  within(casa, (db) =>
    db
      .prepare(
        'UPDATE cast_grants SET expires_at = min(expires_at, ?) WHERE code_hash = ? AND session_hash = ?',
      )
      .run(Date.now() + LAST_PLACE_MS, tokenHash(code), session),
  )
}

/** `value` when it is a text in this form. */
const formed = (value: unknown, form: RegExp) =>
  typeof value === 'string' && form.test(value) ? value : undefined

/** How the server asks itself what a receiver would. */
type Ahead = {
  /** As `posicao` answers. */
  place: (body: Body, owner: Owner) => Promise<Response>
  resolve: (body: Body, owner: Owner, signal: AbortSignal) => Found['answer']
}

/** What the sender said of the title, as it goes to the receiver. */
function titleOf(film: string, said: Body): TvTitle | null {
  const { position, episodeId, season, episode } = said
  if (position !== undefined && !(Number(position) >= 0)) return null
  const place = position !== undefined && { position: Number(position) }
  if (episodeId === undefined) return { film, ...place }
  return typeof episodeId === 'string' &&
    typeof season === 'number' &&
    typeof episode === 'number'
    ? { film, episodeId, season, episode, ...place }
    : null
}

/** Looks for the file of `title` as the receiver will, which has yet to start: with the grant's own rights, and in a
 * scope of its own, since the sender's request ends first. */
function lookAhead(
  grant: Grant,
  title: TvTitle,
  { casas, ahead }: { casas: CastCasas; ahead: Ahead },
) {
  const play = playId()
  // The receiver's own request resolves it then: only the server's reports hear why.
  const failed = (error: unknown) => {
    serverFailed(error)
    return null
  }
  const find = async (signal: AbortSignal): Promise<Found | null> => {
    const known = await standing(grant, casas)
    if (known instanceof Response) return null
    const { owner, casa } = known
    if (!mayPlay(casa, owner)) return null
    const { household } = grant
    const { person } = owner
    const saved = async () => {
      const who = { household, person, chooser: person }
      const read = await ahead.place({ ...title, ...who }, owner)
      return read.status === 200
        ? ((await read.json()) as { position: number }).position
        : undefined
    }
    const position = title.position ?? (await saved())
    if (position === undefined) return null
    const profile = casa.profiles.find((each) => each.person === person)
    if (!profile || signal.aborted) return null
    const asked = firstCastRequest({
      household,
      person,
      title,
      tastes: profile.playbackProfile,
      resumed: position > 0,
      play,
    })
    return { asked, answer: ahead.resolve(asked, owner, signal).catch(failed) }
  }
  startEarly(
    grant.code,
    { session: grant.session, play, ms: CODE_MS },
    (stop) =>
      withRequestScope(() => find(stop).catch(failed), 'cast ahead', stop),
  )
}

// The receiver names a file by an opaque reference. A Cast message can
// never supply the sender with a URL. Keep at most eight files per grant.
const media = new Map<
  string,
  {
    code: string
    session: string
    url: string
    until: number
    playingUntil: number
  }
>()
function dropMedia(code: string, session: string) {
  for (const [id, file] of media)
    if (file.code === code && file.session === session) media.delete(id)
}
function mediaForGrant(code: string, now: number) {
  let kept = 0
  for (const [id, entry] of media) {
    if (entry.until <= now) media.delete(id)
    else if (entry.code === code) kept++
  }
  return kept
}

function makeRoom(code: string, now: number) {
  const full = mediaForGrant(code, now) >= 8
  if (!full && media.size < 1024) return true
  return evictOldest(now, full ? code : undefined)
}

function evictOldest(now: number, code?: string) {
  for (const [id, entry] of media) {
    if (entry.playingUntil > now) continue
    if (code !== undefined && entry.code !== code) continue
    return media.delete(id)
  }
  return false
}

async function castFile(grant: Grant, answer: Response) {
  if (answer.status !== 200) return answer
  const file = (await answer.clone().json()) as Body
  const { url } = file
  const site = serverEnv().APP_ORIGIN
  if (site && typeof url === 'string' && url.startsWith(site + '/api/video/'))
    bindCastVideo(
      url.slice(site.length),
      grant.opened.person,
      castViewer(grant),
    )
  if (
    typeof url !== 'string' ||
    !/^https:\/\/[a-z0-9.-]+\.download\.real-debrid\.com\/d\//i.test(url)
  )
    return answer
  const { code, session } = grant
  const now = Date.now()
  if (!makeRoom(code, now)) return answer
  const castMedia = secret()
  media.set(castMedia, {
    code,
    session,
    url,
    until: now + GRANT_MS,
    playingUntil: 0,
  })
  return Response.json({ ...file, castMedia }, { headers: answer.headers })
}
type Selection = { id: string; track?: string; at?: number }
const tickets = new Map<string, Selection & { until: number }>()
function ticketFor(selection: Selection) {
  for (const [key, value] of tickets)
    if (value.until <= Date.now()) tickets.delete(key)
  if (tickets.size >= 1024) return refused('unavailable')
  const ticket = secret()
  tickets.set(tokenHash(ticket), { ...selection, until: Date.now() + 20_000 })
  return pageAnswer({ ticket })
}
function active(code: string) {
  return found((db) =>
    db
      .prepare(
        'SELECT * FROM cast_grants WHERE code_hash = ? AND grant_hash IS NOT NULL AND expires_at > ?',
      )
      .get(code, Date.now() + LAST_PLACE_MS),
  )
}
function motorGrant(id: string, motor: string, handed: Sender) {
  const file = media.get(id)
  if (
    !file ||
    file.until <= Date.now() ||
    file.session !== handed.session ||
    file.code !== tokenHash(motor)
  )
    return
  const grant = active(file.code)
  if (!grant || grant.opened.person !== handed.opened.person) return
  return grant
}

function selectTrack(id: string, track: unknown, at: unknown) {
  if (track === undefined) return ticketFor({ id })
  if (
    typeof track !== 'string' ||
    !/^\d{1,4}$/.test(track) ||
    typeof at !== 'number' ||
    !Number.isSafeInteger(at) ||
    at < 0
  )
    return refused('invalid_request')
  return ticketFor({ id, track, at })
}

async function forMotor(
  { motor, media: id, track, at, check }: Body,
  handed: Sender,
  casas: CastCasas,
) {
  if (typeof id !== 'string' || typeof motor !== 'string')
    return refused('forbidden')
  const grant = motorGrant(id, motor, handed)
  if (!grant) return refused('forbidden')
  if (check === true)
    return (await allowedFile(id, casas, true))
      ? pageAnswer({ active: true })
      : refused('forbidden')
  return selectTrack(id, track, at)
}
async function consumeTicket(request: Request) {
  if (
    request.headers.has('origin') ||
    request.headers.has('cookie') ||
    request.headers.has('authorization')
  )
    return
  const body = await bodyOf(request)
  if (typeof body?.ticket !== 'string') return
  const key = tokenHash(body.ticket)
  const job = tickets.get(key)
  tickets.delete(key)
  if (!job || job.until <= Date.now()) return
  return job
}

async function redeem(request: Request, casas: CastCasas) {
  const job = await consumeTicket(request)
  if (!job) return refused('forbidden')
  const { id, track, at } = job
  const file = await allowedFile(id, casas, track !== undefined)
  if (!file) return refused('forbidden')
  return pageAnswer({ url: file.url, track, at })
}

async function allowedFile(id: string, casas: CastCasas, playing: boolean) {
  const file = media.get(id)
  if (!file || file.until <= Date.now()) return
  const live = await standing(active(file.code), casas)
  if (
    live instanceof Response ||
    !mayPlay(live.casa, live.owner) ||
    media.get(id) !== file ||
    !active(file.code)
  )
    return
  // Renewal every 15 seconds keeps a stream safe from speculative
  // resolutions. A disconnected sender stops reserving space automatically.
  if (playing) file.playingUntil = Date.now() + 45_000
  return file
}

/** A code for the title the site plays, or the word that the Cast session of
 * one ended. */
export async function serveCastSender(
  request: Request,
  { casas, ahead }: { casas: CastCasas; ahead: Ahead },
): Promise<Response> {
  if (!serverEnv().FILMES_CAST_RECEIVER) return refused('not_found')
  if (
    request.method === 'POST' &&
    request.headers.get('x-finder-motor') === 'cast'
  )
    return redeem(request, casas)
  const sender = await senderOf(request)
  if (!sender) return refused('forbidden')
  const { owner, handed } = sender
  const body = (await bodyOf(request)) ?? {}
  if (typeof body.motor === 'string') return forMotor(body, handed, casas)
  if (typeof body.end === 'string') {
    end(body.end, handed)
    return pageAnswer({ ended: true })
  }
  const household = formed(body.household, /^[a-z0-9-]+$/)
  const film = formed(body.film, /^tt\d{7,10}$/)
  if (!household || !film) return refused('invalid_request')
  // That browser is in one Casa, whatever others her profile is in.
  if (handed.casa && household !== handed.opened.household)
    return refused('forbidden')
  const plays = await casas(household, owner.person)
  if (typeof plays === 'string')
    return refused(plays === 'out' ? 'forbidden' : plays)
  const { membership } = plays
  const titled = { household, membership, film }
  const code = issue(handed, titled)
  // A device was chosen, and its receiver is starting (#4334).
  const title = isObject(body.early) ? titleOf(film, body.early) : null
  if (title)
    lookAhead({ ...handed, ...titled, code: tokenHash(code) }, title, {
      casas,
      ahead,
    })
  return pageAnswer({ code })
}

/** Whoever the grant plays for, with the Casa as the receiver needs it, or the
 * refusal. The rest of the request runs as them. */
async function standing(grant: Grant | null, casas: CastCasas) {
  const owner = grant && (await authFromEnvironment().stillHanded(grant))
  if (owner === 'unavailable') return refused('unavailable')
  if (!owner) return refused('unauthorized')
  const plays = await casas(grant.household, owner.person)
  if (plays === 'unavailable') return refused('unavailable')
  return plays === 'out' || plays.membership !== grant.membership
    ? refused('unauthorized')
    : { owner, casa: plays.casa }
}

const mayPlay = (
  casa: Exclude<Awaited<ReturnType<CastCasas>>, string>['casa'],
  { person }: Owner,
) => casa.playback && !casa.playbackTerms?.pending.includes(person)

async function trade(
  { code, film }: Body,
  origin: string,
  { casas, play: read }: Site,
) {
  if (typeof code !== 'string') return refused('invalid_request')
  const token = secret()
  const now = Date.now()
  const grant = found((db) =>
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
  if (known instanceof Response) return known
  const cookie = COOKIE.set(origin, token)
  const { casa, owner } = known
  const play = grant ? earlyPlay(grant.code) : undefined
  if (!grant || film !== grant.film || !mayPlay(casa, owner))
    return pageAnswer({ ...casa, play }, cookie)
  // Only a read, built from the grant. Never forward a position or revisions
  // supplied with a code. Keep refusals for the receiver's normal retry path.
  const answer = await read(
    {
      household: grant.household,
      film,
      person: owner.person,
      chooser: owner.person,
    },
    owner,
  )
  const place = { status: answer.status, body: await answer.json() }
  return pageAnswer({ ...casa, place, play }, cookie)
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
  const grant = held(token)
  if (grant) dropMedia(grant.code, grant.session)
  for (const casa of [undefined, true] as const)
    within(casa, (db) =>
      db
        .prepare('DELETE FROM cast_grants WHERE grant_hash = ?')
        .run(tokenHash(token)),
    )
  return pageAnswer({ left: true }, COOKIE.end(origin))
}
const held = (token: string) =>
  found((db) =>
    db
      .prepare(
        'SELECT * FROM cast_grants WHERE grant_hash = ? AND expires_at > ?',
      )
      .get(tokenHash(token), Date.now()),
  )

const castViewer = (grant: Grant) => 'cast:' + grant.code

export async function castVideoViewer(request: Request, origin: string) {
  const token = COOKIE.read(request, origin)
  const grant = token && held(token)
  if (!grant) return
  const { castCasas } = await import('./households')
  const live = await standing(grant, castCasas)
  if (!(live instanceof Response) && mayPlay(live.casa, live.owner))
    return castViewer(grant)
}

type Site = {
  casas: CastCasas
  /** Answers what a signed-in browser asks to play, as `owner`. */
  play: (body: Body, owner: Owner, signal?: AbortSignal) => Promise<Response>
}

/** What the player asks with a grant that stands. */
async function played(
  grant: Grant,
  action: string,
  asked: Body,
  {
    owner,
    play,
    asking,
  }: { owner: Owner; play: Site['play']; asking: Request },
) {
  // It names nothing: the server only counts it, or takes its kind of TV out of
  // "em teste" (#4028).
  if (action === 'desfecho')
    return asked.finished === undefined || asked.finished === CAST_RECEIVER
      ? play(asked, owner)
      : refused('forbidden')
  if (!covers(grant, asked)) return refused('forbidden')
  if (action === 'resolver')
    return takeEarly(grant.code, asked, asking, (signal) =>
      play(asked, owner, signal),
    ).then((answer) => castFile(grant, answer))
  if (action !== 'posicao') return play(asked, owner)
  // A signed-in browser says `person` alone.
  const { attendees: _, ...place } = asked
  return play({ ...place, person: owner.person }, owner)
}

/** A request marked as the receiver's. */
export async function serveCastReceiver(
  request: Request,
  action: string,
  site: Site,
): Promise<Response> {
  const { casas, play } = site
  const { APP_ORIGIN: origin } = serverEnv()
  const known = WITH_GRANT.has(action) || action === TRADE || action === LEAVE
  if (!known || !isFromPage(request, origin)) return refused('forbidden')
  const asked = await bodyOf(request)
  if (!asked) return refused('invalid_request')
  if (action === TRADE) return trade(asked, origin, site)
  const token = COOKIE.read(request, origin)
  if (!token) return refused('unauthorized')
  if (action === LEAVE) return leave(token, origin)
  const grant = held(token)
  const stands = await standing(grant, casas)
  return stands instanceof Response
    ? stands
    : played(grant!, action, asked, {
        owner: stands.owner,
        play,
        asking: request,
      })
}
