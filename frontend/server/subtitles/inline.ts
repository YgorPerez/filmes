import { randomUUID } from 'node:crypto'
import { safeAddress } from '../direct-http'
import { subtitleLanguage, subtitleNames } from './offer-metadata'
import type { Offer } from './opensubtitles-v3'

export type InlineOffers = Offer[]

/** Keep signed addresses on the server. Only the selected source's opaque
 * handle comes back with the authorized subtitle request. */
const LIFETIME = 6 * 60 * 60 * 1000
const offers = new Map<
  string,
  { household: string; list: Offer[]; expires: number }
>()
const tokens = new WeakMap<Offer[], Map<string, string>>()

export function streamOffers(
  value: unknown,
  addon: string,
  _base: string,
): { inline?: Offer[] } {
  if (!Array.isArray(value)) return {}
  const inline: Offer[] = []
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || !entry) continue
    const item = entry as Record<string, unknown>
    if (typeof item.lang !== 'string') continue
    const language = subtitleLanguage(item.lang)
    const url = safeAddress(item.url)
    // A configured path is safe to retain here. Only the server follows it.
    if (!language || !url) continue
    const names = subtitleNames(
      item.name,
      item.label,
      item.title,
      item.filename,
    ).filter((name) => !name.includes('://'))
    if (item.forced === true) names.unshift('Forced')
    inline.push({
      language,
      provider: addon,
      source: url.href,
      match: 'imdb',
      hearingImpaired: item.hearingImpaired === true,
      names,
    })
  }
  return inline.length ? { inline } : {}
}

export function inlineToken(household: string, list?: Offer[]) {
  if (!list?.length) return undefined
  const byHousehold = tokens.get(list) ?? new Map<string, string>()
  const previous = byHousehold.get(household)
  if (previous && liveOffer(previous)) return previous
  const token = randomUUID()
  byHousehold.set(household, token)
  tokens.set(list, byHousehold)
  offers.set(token, { household, list, expires: Date.now() + LIFETIME })
  if (offers.size > 2000) discard(offers.keys().next().value!)
  return token
}

function discard(token: string) {
  const entry = offers.get(token)
  if (!entry) return
  tokens.get(entry.list)?.delete(entry.household)
  offers.delete(token)
}

function liveOffer(token: string) {
  const entry = offers.get(token)
  if (entry && Date.now() >= entry.expires) {
    discard(token)
    return
  }
  return entry
}

export function streamSubtitles(household: string, token: unknown) {
  const entry = typeof token === 'string' ? liveOffer(token) : undefined
  return entry?.household === household ? entry.list : []
}
