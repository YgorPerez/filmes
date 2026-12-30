import { randomUUID } from 'node:crypto'
import { safeAddress, showsAddon } from '../direct-http'
import { subtitleLanguage, subtitleNames } from './offer-metadata'
import type { Offer } from './opensubtitles-v3'

export type InlineOffers = Offer[]

/** Keep signed addresses on the server. Only the selected source's opaque
 * handle comes back with the authorized subtitle request. */
const offers = new Map<string, Offer[]>()
const tokens = new WeakMap<Offer[], string>()

export function streamOffers(
  value: unknown,
  addon: string,
  base: string,
): { inline?: Offer[] } {
  if (!Array.isArray(value)) return {}
  const inline: Offer[] = []
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || !entry) continue
    const item = entry as Record<string, unknown>
    if (typeof item.lang !== 'string') continue
    const language = subtitleLanguage(item.lang)
    const url = safeAddress(item.url)
    if (!language || !url || showsAddon(url, base)) continue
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

export function inlineToken(list?: Offer[]) {
  if (!list?.length) return undefined
  const token = tokens.get(list) ?? randomUUID()
  tokens.set(list, token)
  offers.delete(token)
  offers.set(token, list)
  if (offers.size > 2000) offers.delete(offers.keys().next().value!)
  return token
}

export function streamSubtitles(token: unknown) {
  return typeof token === 'string' ? (offers.get(token) ?? []) : []
}
