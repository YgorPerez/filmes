// The browsers signed in to a Casa without a Conta (#1845), in memory: how
// many there may be, which one leaves for the next, and the Casa each is in.
// Server only.
//
// `engine` below takes each call's `account` as it comes (`appSignedEngine`): nobody is signed in there.

import {
  browserRemoteId,
  openableInCasa,
  openInCasa,
  profileInCasa,
  type Engine,
  type HouseholdAccess,
  type OpenedProfile,
  type Outcome,
} from '@filmes/engine'
import { randomBytes } from 'node:crypto'
import { loginBack } from '#/content/paths'
import { logEngineError } from './engine-log'
import type { HandedProfile } from './profile-session'
import { readCookie } from './server-env'

type Browser = {
  /** `proofs`: of each PIN typed there, by whose it is. */
  readonly access: HouseholdAccess & { readonly proofs: Map<string, string> }
  readonly expires: number
  /** The hash of its cookie, which names it where the cookie may not go. */
  readonly hash: string
  /** Where it was going when it had to enter the Casa (#4068), and until when. */
  back?: { readonly to: string; readonly until: number }
  /** Whose pages are open there besides the Casa's own (#3679). */
  pages?: CasaPages
  /** This opening of the browser, which a cookie of its own names. */
  opening: string
  /** Who watches there, and what each plays. */
  primary?: string
  readonly playing: Map<string, string>
  savedHome?: unknown
  discovery?: unknown
}

/** A face as the menu draws it. */
export type GroupFace = {
  readonly person: string
  readonly name: string
  readonly avatar: {
    readonly initial: string
    readonly color?: number | undefined
    readonly id?: string
  }
}

export type CasaPages = {
  /** The address of the Casa's own page of who watches. */
  readonly home: string
  /** The faces of the group that watches, for the menu of every page (#3671);
   * none for one alone. */
  readonly group?: readonly GroupFace[]
  /** Null once something of the profile changed: closed for good. */
  opened: OpenedProfile | null
}

export const HOUSEHOLD_COOKIE = 'finder_casa'
/** Has no Max-Age, so it ends when the browser closes, and with it the proof
 * of each PIN typed there (#3671). The Casa stays, by the cookie above. */
const OPENING_COOKIE = 'finder_casa_aberta'
// Like pending TV pairings, these disappear on restart. No shared token is a Conta or TV token.
const browsers = new Map<string, Browser>()

/** The sessions as `households.ts`, the only one that adds any, keeps them. */
export const browserSessions = <Session extends Browser>() =>
  browsers as Map<string, Session>

export const newOpening = () => randomBytes(32).toString('base64url')

export const openingCookie = ({ opening }: Browser, secure: boolean) =>
  `${OPENING_COOKIE}=${opening}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`

const sameOpening = (request: Request, { opening }: Browser) =>
  readCookie(request, OPENING_COOKIE) === opening

/** The live session of the browser that asks. Closed and opened again since a
 * PIN was typed there, it is as before any was. */
export function browserOf(request: Request) {
  const entry = browsers.get(readCookie(request, HOUSEHOLD_COOKIE) ?? '')
  if (!entry || entry.expires <= Date.now()) return undefined
  if (entry.access.proofs.size > 0 && !sameOpening(request, entry))
    endProofs(entry)
  return entry
}

/** Forgets each PIN typed there, who watched by one and what they played. */
function endProofs(entry: Browser) {
  entry.access.proofs.clear()
  entry.playing.clear()
  delete entry.primary
  delete entry.savedHome
  delete entry.discovery
  if (entry.pages?.opened?.pin) entry.pages.opened = null
}

/** The answer to a PIN, with the cookie of this opening of the browser when it
 * has none: the PIN stands until she closes it. */
export function provenHere(
  request: Request,
  answer: Response,
  { secure }: { secure: boolean },
) {
  const entry = browsers.get(readCookie(request, HOUSEHOLD_COOKIE) ?? '')
  if (!entry || entry.access.proofs.size === 0 || sameOpening(request, entry))
    return answer
  entry.opening = newOpening()
  answer.headers.append('set-cookie', openingCookie(entry, secure))
  return answer
}

/** Someone signed in there (#3671): whoever was open is not when she signs
 * out, and the Casa's page asks who is watching. */
export function closePages(request: Request) {
  const entry = browserOf(request)
  if (!entry) return
  endProofs(entry)
  if (entry.pages) entry.pages = { home: '/perfis', opened: null }
}

/** The Casa whose Acesso compartilhado is open in the browser that asks. */
export const openHousehold = (request: Request) =>
  browserOf(request)?.access.household

/** Someone entered the Casa on her way to one of a TV's pages. */
const BACK_MS = 10 * 60_000
/** `value` when it is one of them: a code of `/tv`, or a title to cast. */
export function tvBack(value: unknown) {
  const back = loginBack(value)
  return back && /^\/(?:tv|transmitir)(?:\?|$)/.test(back) ? back : undefined
}
export const backTo = (to: string | undefined) =>
  to === undefined ? {} : { back: { to, until: Date.now() + BACK_MS } }

/** Where that browser was going, said once there is who watches there. */
export function takeBack(request: Request) {
  const entry = browserOf(request)
  if (!entry?.back || !entry.pages?.opened) return null
  const { to, until } = entry.back
  delete entry.back
  return until > Date.now() ? to : null
}

/** What puts a TV in that browser's Casa (#4068): what it entered by, and no
 * PIN typed there. */
export function casaAccess(request: Request): HouseholdAccess | null {
  const entry = browserOf(request)
  if (!entry) return null
  const { household, session, revision } = entry.access
  return { household, session, revision }
}

/** What a TV remembers of that browser: the start of its cookie's hash, which
 * opens nothing and ends with its stay in the Casa. */
export function casaRemote(request: Request) {
  const entry = browserOf(request)
  return entry ? browserRemoteId(entry.hash) : null
}

const byHash = (matches: (hash: string) => boolean) =>
  [...browsers.values()].find(
    ({ hash, expires }) => expires > Date.now() && matches(hash),
  )

/** Whether the browser a TV of `household` remembers as `id` is still in that
 * Casa. It is while nobody can say. */
export async function hasCasaRemote(
  engine: Engine,
  id: string,
  household: string,
) {
  const entry = byHash((hash) => browserRemoteId(hash) === id)
  if (entry?.access.household !== household) return false
  const outcome = await engine.run(openableInCasa(entry.access))
  if (outcome.exitCode === 0) return true
  if (ended(outcome)) return false
  logEngineError(outcome)
  return true
}

/** The Casa has another password: what it opened is over, and nothing failed. */
const ended = (outcome: Outcome<unknown>) =>
  outcome.exitCode !== 0 &&
  outcome.output.error.reason === 'household_access_ended'

/** Opens every page of `person` in that browser (#3679), as she is now: hers,
 * or in a group those of who chooses. `selected` says whether they are still
 * who watches there once the engine answered. */
export async function openPages(
  engine: Engine,
  entry: Browser,
  person: string,
  { home, group }: Pick<CasaPages, 'home' | 'group'>,
  selected: () => boolean,
) {
  const { proofs, ...access } = entry.access
  const outcome = await engine.run(
    openInCasa(access, person, [...proofs.values()]),
  )
  if (outcome.exitCode !== 0 && !ended(outcome)) logEngineError(outcome)
  if (!selected()) return
  const opened = outcome.exitCode === 0 ? outcome.output : null
  if (opened) entry.pages = { home, opened, ...(group && { group }) }
  else delete entry.pages
}

/** `opened` as the Casa has her now: null when something of her changed, or
 * of the Casa's password. */
async function standing(engine: Engine, entry: Browser, opened: OpenedProfile) {
  const { proofs, ...access } = entry.access
  const outcome = await engine.run(
    profileInCasa(access, opened, [...proofs.values()]),
  )
  if (outcome.exitCode === 0) return outcome.output
  if (ended(outcome)) return null
  logEngineError(outcome)
  return 'unavailable'
}

/** The profile that browser has open, for what plays it on a Chromecast
 * (#4068), and until when it is in the Casa at most. */
export function handedInCasa(
  request: Request,
): (HandedProfile & { until: number }) | null {
  const entry = browserOf(request)
  const opened = entry?.pages?.opened
  return entry && opened
    ? {
        casa: true,
        session: entry.hash,
        account: '',
        opened,
        until: entry.expires,
      }
    : null
}

/** Who plays as `handed`, while its browser is in the Casa and the profile
 * stands. One with a PIN ends as soon as that browser forgets the PIN. */
export async function stillHandedInCasa(
  engine: Engine,
  { session, opened }: HandedProfile,
) {
  const entry = byHash((hash) => hash === session)
  return entry ? standing(engine, entry, opened) : null
}

/** The profile a Casa's browser has open, looked up at each request
 * (`Auth.profileSession`), or null. It asks for the password, her place in the
 * Casa and her PIN as they were, and what changed closes it. */
export async function casaProfile(engine: Engine, request: Request) {
  const entry = browserOf(request)
  const pages = entry?.pages
  const opened = pages?.opened
  if (!entry || !pages || !opened) return null
  const profile = await standing(engine, entry, opened)
  // Nothing is known to have changed: closed for this request alone.
  if (profile === 'unavailable') return null
  if (!profile) {
    if (pages.opened === opened) pages.opened = null
    return null
  }
  // The browser left the Casa or changed profile while the engine answered.
  if (
    browserOf(request) !== entry ||
    entry.pages?.opened?.person !== profile.person
  )
    return null
  const { home, group } = pages
  return { ...profile, home, group, household: opened.household }
}

/** The faces of the Casa that browser entered; null when it is in none. */
export async function casaFaces(engine: Engine, request: Request) {
  const entry = browserOf(request)
  if (!entry) return null
  const outcome = await engine.run(openableInCasa(entry.access))
  if (outcome.exitCode === 0) return outcome.output
  if (ended(outcome)) return null
  logEngineError(outcome)
  throw new Error('unavailable')
}

/** Where that browser opens again the profile that closed, said once: the
 * Casa's page asks for the PIN or who is watching. On her way to a TV's page
 * (`back`) it is always there, and then goes on to it. */
export function reopenPath(request: Request, back?: string) {
  const entry = browserOf(request)
  if (entry && back !== undefined) Object.assign(entry, backTo(back))
  if (!entry?.pages || entry.pages.opened)
    return entry && back !== undefined ? '/perfis' : null
  const { home } = entry.pages
  delete entry.pages
  return home
}

/** Lets one more browser into `household`: past `each`, that Casa's oldest
 * leaves; past `all`, the oldest of the Casa that has the most. */
export function makeRoom(
  sessions: Map<string, { readonly access: { readonly household: string } }>,
  household: string,
  { each, all }: { each: number; all: number },
) {
  const byCasa = Map.groupBy(
    sessions.keys(),
    (id) => sessions.get(id)!.access.household,
  )
  const own = byCasa.get(household) ?? []
  if (own.length >= each) sessions.delete(own[0]!)
  if (sessions.size < all) return
  const most = [...byCasa.values()].reduce((a, b) =>
    b.length > a.length ? b : a,
  )
  sessions.delete(most[0]!)
}
