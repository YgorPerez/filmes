// The browsers signed in to a Casa without a Conta (#1845), in memory: how
// many there may be, which one leaves for the next, and the Casa each is in.
// Server only.
//
// `engine` below takes each call's `account` as it comes (`appSignedEngine`): nobody is signed in there.

import {
  openableInCasa,
  openInCasa,
  profileInCasa,
  type Engine,
  type HouseholdAccess,
  type OpenedProfile,
  type Outcome,
} from '@filmes/engine'
import { logEngineError } from './engine-log'
import { readCookie } from './server-env'

type Browser = {
  /** `proofs`: of each PIN typed there, by whose it is. */
  readonly access: HouseholdAccess & { readonly proofs: Map<string, string> }
  readonly expires: number
  /** Whose pages are open there besides the Casa's own (#3679). */
  pages?: CasaPages
}

export type CasaPages = {
  /** The address of the Casa's own page of who watches. */
  readonly home: string
  /** Null once something of the profile changed: closed for good. */
  opened: OpenedProfile | null
}

export const HOUSEHOLD_COOKIE = 'finder_casa'
// Like pending TV pairings, these disappear on restart. No shared token is a Conta or TV token.
const browsers = new Map<string, Browser>()

/** The sessions as `households.ts`, the only one that adds any, keeps them. */
export const browserSessions = <Session extends Browser>() =>
  browsers as Map<string, Session>

/** The live session of the browser that asks. */
function browserOf(request: Request) {
  const entry = browsers.get(readCookie(request, HOUSEHOLD_COOKIE) ?? '')
  return entry && entry.expires > Date.now() ? entry : undefined
}

/** The Casa whose Acesso compartilhado is open in the browser that asks. */
export const openHousehold = (request: Request) =>
  browserOf(request)?.access.household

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
  home: string,
  selected: () => boolean,
) {
  const { proofs, ...access } = entry.access
  const outcome = await engine.run(
    openInCasa(access, person, [...proofs.values()]),
  )
  if (outcome.exitCode !== 0 && !ended(outcome)) logEngineError(outcome)
  if (!selected()) return
  const opened = outcome.exitCode === 0 ? outcome.output : null
  if (opened) entry.pages = { home, opened }
  else delete entry.pages
}

/** The profile a Casa's browser has open, looked up at each request
 * (`Auth.profileSession`), or null. It asks for the password, her place in the
 * Casa and her PIN as they were, and what changed closes it. */
export async function casaProfile(engine: Engine, request: Request) {
  const entry = browserOf(request)
  const pages = entry?.pages
  const opened = pages?.opened
  if (!entry || !pages || !opened) return null
  const { proofs, ...access } = entry.access
  const outcome = await engine.run(
    profileInCasa(access, opened, [...proofs.values()]),
  )
  if (outcome.exitCode !== 0 && !ended(outcome)) {
    // Nothing is known to have changed: closed for this request alone.
    logEngineError(outcome)
    return null
  }
  const profile = outcome.exitCode === 0 ? outcome.output : null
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
  return { ...profile, home: pages.home, household: opened.household }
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
 * Casa's page asks for the PIN or who is watching. */
export function reopenPath(request: Request) {
  const entry = browserOf(request)
  if (!entry?.pages || entry.pages.opened) return null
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
