// When this server may read a Real-Debrid link for a page (#3620).
// Real-Debrid takes a key that plays from several addresses at once for a
// shared one, and may block it. So a video starts here only while no other
// network plays on the key, a Casa's or a Chave do Finder alike. When it
// refuses this server's own address, only this path rests: the key plays on
// from the devices. All in memory, by the client's opaque `account`.
import type { DebridClient } from './debrid-client'

type Key = Pick<DebridClient, 'service' | 'account'>

/** How long a play counts after the last sign of it, a video read here too. */
export const ACTIVE_MS = 2 * 60_000
/** How long a title is known to play on a key: a film with its pauses. */
const PLAY_MS = 12 * 3_600_000
const REST_MS = 30 * 60_000

/** By key, when each network last played on it. */
const networks = new Map<string, Map<string, number>>()
/** By who plays what, the key it plays on: a player that saves its place does
 * not say. */
const plays = new Map<string, { account: string; at: number }>()
let restsUntil = 0

function prune(now: number) {
  for (const [play, { at }] of plays)
    if (at + PLAY_MS <= now) plays.delete(play)
  for (const [account, seen] of networks) {
    for (const [network, at] of seen)
      if (at + ACTIVE_MS <= now) seen.delete(network)
    if (!seen.size) networks.delete(account)
  }
}

function active(play: string, account: string, network: string) {
  const now = Date.now()
  prune(now)
  plays.set(play, { account, at: now })
  const seen = networks.get(account) ?? new Map<string, number>()
  networks.set(account, seen.set(network, now))
}

/** The key's account, when its links are Real-Debrid's. */
export const watchedAccount = ({ service, account }: Key) =>
  service === 'real-debrid' ? account : undefined

/** A link of `key` went to `network`, for `play`. */
export function playStarts(play: string, key: Key, network: string) {
  const account = watchedAccount(key)
  if (account !== undefined) active(play, account, network)
}

/** `play` saved its place, from `network`. */
export function playGoesOn(play: string, network: string) {
  const known = plays.get(play)
  if (known) active(play, known.account, network)
}

/** Why no video of the account starts here now for `network`. */
export function proxyRefusal(account: string, network: string) {
  const now = Date.now()
  prune(now)
  if (restsUntil > now) return 'resting'
  const others = [...(networks.get(account)?.keys() ?? [])]
  return others.some((other) => other !== network) ? 'elsewhere' : undefined
}

/** Rests the path when `status` is how Real-Debrid refuses an address of a
 * datacenter, and gives whether it did. Says nothing of the key. */
export function restsAfter(status: number) {
  if (status !== 403 && status !== 503) return false
  restsUntil = Date.now() + REST_MS
  return true
}

/** Forgets it all: for tests. */
export function forgetRealDebridProxy() {
  networks.clear()
  plays.clear()
  restsUntil = 0
}
