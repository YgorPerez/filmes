import type { Engine } from '@filmes/engine'
import { OPEN_PAGE_HEADER, OPEN_PAGE_MAX_AGE } from '#/content/open-page'

// An open page for visitors (#2061, map #2059): Explorar now, Lançamentos and Hoje next. What a visitor reads is the
// same for every visitor, so the server keeps it in memory for `OPEN_PAGE_MAX_AGE` seconds, by the page and its
// filters (`visitorCache`), and her HTML may be kept as long by the browser (`openPageResponse`): Cloudflare keeps no
// HTML without a page rule, so the memory is what spares the engine a crawler's requests. A Dono's page stays
// `private, no-store`, as every server function sets it (`ownerMiddleware`). Server only.

/** A read kept for visitors: `read(key, compute)` gives what `compute`
 * gave for `key` in the last `ttl` milliseconds, or computes it. A failed
 * read (rejected, or null: the engine could not run) is not kept, nor one
 * that `compute` spoiled: it answered without a part the engine refused
 * (`spoiledOnFailure`), which goes to that request alone. */
interface VisitorCache<A> {
  read: (key: string, compute: (spoil: () => void) => Promise<A>) => Promise<A>
}

/** `engine`, calling `spoil` on each read it refuses: a page that does
 * without that part still answers, and is not kept. */
export const spoiledOnFailure = (
  engine: Engine,
  spoil: () => void,
): Engine => ({
  ...engine,
  run: async (effect, options) => {
    const outcome = await engine.run(effect, options)
    if (outcome.exitCode !== 0) spoil()
    return outcome
  },
})

export function visitorCache<A>({
  ttl = OPEN_PAGE_MAX_AGE * 1000,
  max = 500,
  now = Date.now,
}: {
  ttl?: number
  /** How many keys at most: the oldest goes first. */
  max?: number
  now?: () => number
} = {}): VisitorCache<A> {
  const kept = new Map<string, { at: number; value: Promise<A> }>()
  return {
    read(key, compute) {
      // Insertion order is expiry order. A crawl may never repeat a key.
      const at = now()
      for (const [old, entry] of kept) {
        if (at - entry.at < ttl) break
        kept.delete(old)
      }
      const hit = kept.get(key)
      if (hit) return hit.value
      let spoiled = false
      const value = compute(() => {
        spoiled = true
      })
      kept.set(key, { at, value })
      if (kept.size > max) {
        const [oldest] = kept.keys()
        if (oldest !== undefined) kept.delete(oldest)
      }
      const forget = () => {
        if (kept.get(key)?.value === value) kept.delete(key)
      }
      value.then((answer) => {
        if (answer === null || spoiled) forget()
      }, forget)
      return value
    },
  }
}

/** The response of a page: an open page a visitor got (its route said so
 * with `openPageHeaders`) may be kept by any cache for
 * `OPEN_PAGE_MAX_AGE` seconds, varying by the cookie, so the same browser
 * logged in asks again; every other response goes as it is. The mark
 * never leaves the server. */
export function openPageResponse(response: Response): Response {
  if (!response.headers.has(OPEN_PAGE_HEADER)) return response
  const headers = new Headers(response.headers)
  headers.delete(OPEN_PAGE_HEADER)
  if (response.status === 200 && !headers.has('set-cookie')) {
    headers.set('Cache-Control', `public, max-age=${OPEN_PAGE_MAX_AGE}`)
    headers.append('Vary', 'Cookie')
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
