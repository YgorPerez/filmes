// The browsers signed in to a Casa without a Conta (#1845), in memory: how
// many there may be, which one leaves for the next, and the Casa each is in.
// Server only.

import { readCookie } from './owners'

type Browser = {
  readonly access: { readonly household: string }
  readonly expires: number
}

export const HOUSEHOLD_COOKIE = 'finder_casa'
// Like pending TV pairings, these disappear on restart. No shared token is a Conta or TV token.
const browsers = new Map<string, Browser>()

/** The sessions as `households.ts`, the only one that adds any, keeps them. */
export const browserSessions = <Session extends Browser>() =>
  browsers as Map<string, Session>

/** The Casa whose Acesso compartilhado is open in the browser that asks. */
export function openHousehold(request: Request) {
  const entry = browsers.get(readCookie(request, HOUSEHOLD_COOKIE) ?? '')
  return entry && entry.expires > Date.now()
    ? entry.access.household
    : undefined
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
