// A one-use receipt joins a player's outcome to the source it was allowed
// to play. No URLs, provider names or viewers survive the request.
import { createHmac, randomBytes } from 'node:crypto'
import type {
  DeliveryPath,
  PlaybackContext,
} from '@filmes/finder/playback-outcome'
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

const pending = recent<{ host: string; profile: string; file?: string }>(
  ATTEMPT,
)
const measured = recent<boolean>(WINDOW)
const rates = recent<number>(WINDOW)
const failures = recent<number>(WINDOW)
const hosts = recent<string>(WINDOW)

type Route = 'link' | 'torrent' | 'debrid'
type Listing = Pick<Stream, 'hash' | 'index' | 'addons' | 'direct'>
type Mode =
  | 'cast'
  | `${'app' | 'web' | 'motor'}-${PlaybackContext['device'] | 'unknown'}`

export function deliveryHistory(
  { household, attendees }: { household: string; attendees: readonly string[] },
  mode: Mode,
) {
  const profile = opaque(household, attendees, mode)
  // Before opening a debrid file, only a previous resolution can say which
  // host served it. Peers have no host: keep each swarm separate.
  function bucket(
    stream: Listing,
    route: Route,
    url?: string,
    service?: string,
  ) {
    const scope = opaque(profile, stream.addons[0], route, service)
    if (route === 'torrent') return opaque(scope, stream.hash)
    const file = opaque(scope, stream.hash, stream.index ?? 0)
    const address = stream.direct?.url ?? url
    if (!address) return hosts.get(file)
    const host = URL.parse(address)?.hostname
    if (!host) return undefined
    const key = opaque(scope, host)
    if (route === 'debrid') hosts.set(file, key)
    return key
  }
  return {
    measured: () => measured.get(profile) === true,
    issue(stream: Listing, route: Route, url?: string, service?: string) {
      const key = bucket(stream, route, url, service)
      if (!key) return undefined
      const receipt = randomBytes(16).toString('hex')
      pending.set(receipt, {
        host: key,
        profile,
        file:
          route === 'debrid'
            ? opaque(key, stream.hash, stream.index ?? 0)
            : undefined,
      })
      return receipt
    },
    throughput: (stream: Listing, path: DeliveryPath, service?: string) => {
      const host = bucket(stream, 'debrid', undefined, service)
      return host === undefined
        ? undefined
        : rates.get(opaque(opaque(host, stream.hash, stream.index ?? 0), path))
    },
    unreliable: (
      stream: Listing,
      route: Route,
      path: DeliveryPath = 'direct',
      service?: string,
    ) => {
      const key = bucket(stream, route, undefined, service)
      return key !== undefined && (failures.get(opaque(key, path)) ?? 0) >= 2
    },
  }
}

export function recordDelivery(
  receipt: unknown,
  result: unknown,
  path: unknown = 'direct',
  rate?: unknown,
) {
  if (path !== 'direct' && path !== 'conversion' && path !== 'proxy')
    return false
  if (typeof receipt !== 'string' || !/^[a-f0-9]{32}$/.test(receipt))
    return false
  const attempt = pending.get(receipt)
  if (result === 'measured') {
    if (typeof rate !== 'number' || !Number.isSafeInteger(rate) || rate <= 0)
      return false
    if (attempt?.file) {
      measured.set(attempt.profile, true)
      rates.set(opaque(attempt.file, path), rate)
      // The terminal outcome can still arrive, but never a second sample.
      attempt.file = undefined
    }
    return true
  }
  if (
    result !== 'failed' &&
    result !== 'stalled' &&
    result !== 'completed' &&
    result !== 'cancelled'
  )
    return false
  if (attempt) {
    const key = opaque(attempt.host, path)
    pending.delete(receipt)
    if (result === 'completed') failures.delete(key)
    if (result === 'stalled' || result === 'failed')
      failures.set(key, (failures.get(key) ?? 0) + 1)
  }
  return true
}
