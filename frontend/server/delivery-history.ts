// A one-use receipt joins a player's outcome to the source it was allowed
// to play. No URLs, provider names or viewers survive the request.
import { createHmac, randomBytes } from 'node:crypto'
import type { Stream } from './addons/stremio'

const salt = randomBytes(32)
const opaque = (...parts: unknown[]) =>
  createHmac('sha256', salt).update(JSON.stringify(parts)).digest('hex')

const WINDOW = 30 * 60_000
const ATTEMPT = 6 * 60 * 60_000

function recent<T>(lifetime: number) {
  const entries = new Map<string, { value: T; until: number }>()
  return {
    get(key: string) {
      const entry = entries.get(key)
      return entry && entry.until > Date.now() ? entry.value : undefined
    },
    delete: (key: string) => entries.delete(key),
    set(key: string, value: T) {
      entries.delete(key)
      entries.set(key, { value, until: Date.now() + lifetime })
      for (const [oldest, entry] of entries) {
        if (entries.size <= 1024 && entry.until > Date.now()) break
        entries.delete(oldest)
      }
    },
  }
}

const pending = recent<string>(ATTEMPT)
const failures = recent<number>(WINDOW)
const hosts = recent<string>(WINDOW)

type Route = 'link' | 'torrent' | 'debrid'
type Listing = Pick<Stream, 'hash' | 'addons' | 'direct'>

export function deliveryHistory(
  { household, attendees }: { household: string; attendees: readonly string[] },
  mode: string,
) {
  const profile = opaque(household, attendees, mode)
  // Before opening a debrid file, only a previous resolution can say which
  // host served it. Peers have no host: keep each swarm separate.
  function bucket(stream: Listing, route: Route, url?: string) {
    const scope = opaque(profile, stream.addons[0], route)
    if (route === 'torrent') return opaque(scope, stream.hash)
    const file = opaque(scope, stream.hash)
    const address = stream.direct?.url ?? url
    if (!address) return hosts.get(file)
    const host = URL.parse(address)?.hostname
    if (!host) return undefined
    const key = opaque(scope, host)
    if (route === 'debrid') hosts.set(file, key)
    return key
  }
  return {
    issue(stream: Listing, route: Route, url?: string) {
      const key = bucket(stream, route, url)
      if (!key) return undefined
      const receipt = randomBytes(16).toString('hex')
      pending.set(receipt, key)
      return receipt
    },
    unreliable(stream: Listing, route: Route) {
      const key = bucket(stream, route)
      return key !== undefined && (failures.get(key) ?? 0) >= 2
    },
  }
}

export function recordDelivery(receipt: unknown, result: unknown) {
  if (typeof receipt !== 'string' || !/^[a-f0-9]{32}$/.test(receipt))
    return false
  if (
    result !== 'failed' &&
    result !== 'stalled' &&
    result !== 'completed' &&
    result !== 'cancelled'
  )
    return false
  const key = pending.get(receipt)
  if (key) {
    pending.delete(receipt)
    if (result === 'completed') failures.delete(key)
    if (result === 'stalled' || result === 'failed')
      failures.set(key, (failures.get(key) ?? 0) + 1)
  }
  return true
}
