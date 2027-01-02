import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { addonPolicy } from '../direct-http'
import { safeAddress } from '../public-address'
import { subtitleLanguage, subtitleNames } from './offer-metadata'
import type { Offer } from './opensubtitles-v3'

// A public file id must not let a client guess a short configuration key.
// Scope reuse to the lifetime of this server, like the handles below.
const cacheKey = randomBytes(32)
export const inlinePolicy = Symbol('inlinePolicy')
export type InlineOffers = (Offer & {
  [inlinePolicy]: {
    id: string
    sensitiveText: (text: string) => boolean
    allowRequest: (url: URL) => boolean
  }
})[]

/** Keep signed addresses on the server. Only the selected source's opaque
 * handle comes back with the authorized subtitle request. */
const LIFETIME = 6 * 60 * 60 * 1000
const offers = new Map<
  string,
  { household: string; title?: string; list: InlineOffers; expires: number }
>()
const tokens = new WeakMap<InlineOffers, Map<string, string>>()

export function streamOffers(
  value: unknown,
  addon: string,
  base: string,
): { inline?: InlineOffers } {
  if (!Array.isArray(value)) return {}
  const inline: InlineOffers = []
  const { allowRequest, sensitiveText } = addonPolicy(base)
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || !entry) continue
    const item = entry as Record<string, unknown>
    if (typeof item.lang !== 'string') continue
    const language = subtitleLanguage(item.lang)
    const url = safeAddress(item.url)
    // A configured path is safe to retain here. Only the server follows it.
    if (!language || !url || !allowRequest(url)) continue
    const names = subtitleNames(
      item.name,
      item.label,
      item.title,
      item.filename,
    ).filter((name) => !name.includes('://'))
    if (item.forced === true) names.unshift('Forced')
    const id = createHmac('sha256', cacheKey)
      .update(JSON.stringify([base, url.href]))
      .digest('hex')
      .slice(0, 32)
    inline.push({
      [inlinePolicy]: { id, allowRequest, sensitiveText },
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

export function inlineToken(
  household: string,
  list?: InlineOffers,
  title?: string,
) {
  if (!list?.length) return undefined
  const byHousehold = tokens.get(list) ?? new Map<string, string>()
  const scope = JSON.stringify([household, title])
  const previous = byHousehold.get(scope)
  if (previous && liveOffer(previous)) return previous
  const token = randomUUID()
  byHousehold.set(scope, token)
  tokens.set(list, byHousehold)
  offers.set(token, { household, title, list, expires: Date.now() + LIFETIME })
  if (offers.size > 2000) discard(offers.keys().next().value!)
  return token
}

function discard(token: string) {
  const entry = offers.get(token)
  if (!entry) return
  tokens.get(entry.list)?.delete(JSON.stringify([entry.household, entry.title]))
  offers.delete(token)
  for (const [id, file] of files) if (file.token === token) files.delete(id)
}

export function forgetInline(household: string) {
  for (const [token, entry] of offers)
    if (entry.household === household) discard(token)
}

function liveOffer(token: string) {
  const entry = offers.get(token)
  if (entry && Date.now() >= entry.expires) {
    discard(token)
    return
  }
  return entry
}

export function streamSubtitles(
  household: string,
  token: unknown,
  title?: string,
) {
  const entry = typeof token === 'string' ? liveOffer(token) : undefined
  return entry?.household === household &&
    (!entry.title || entry.title === title)
    ? entry.list
    : []
}

// Separate namespace and bounded memory only. A late download cannot
// extend the lifetime of the stream that authorized it.
export type InlineReader = {
  key: string
  allows: (request: Request) => Promise<boolean>
}
const files = new Map<
  string,
  { token: string; vtt: string; reader?: InlineReader }
>()

export function inlineFile(id: string) {
  const file = files.get(id)
  const entry = file && liveOffer(file.token)
  if (entry && file)
    return { household: entry.household, vtt: file.vtt, reader: file.reader }
}

export async function resolveInline(
  token: unknown,
  key: string,
  download: () => Promise<string | null>,
  reader?: InlineReader,
) {
  if (typeof token !== 'string') return
  const entry = liveOffer(token)
  if (!entry?.list.some((item) => item[inlinePolicy].id === key)) return
  const id =
    'i-' +
    createHmac('sha256', cacheKey)
      .update(token + key + (reader?.key ?? ''))
      .digest('hex')
      .slice(0, 32)
  if (!files.has(id)) {
    const vtt = await download()
    if (!vtt || !liveOffer(token)) return
    files.set(id, { token, vtt, reader })
    if (files.size > 128) files.delete(files.keys().next().value!)
  }
  return id
}
