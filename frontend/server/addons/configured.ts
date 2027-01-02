// The addons an admin adds without code (#3601): `FILMES_ADDONS`, a JSON
// array of `{ name, url, timeoutMs?, warm?, ownerAccount? }` the deploy writes from its
// secret (ADR 0006). An entry that is wrong is left out, and the log says
// which one by its index and why, never what it holds: an address may carry
// somebody's key.
import { object } from '#/platform/is-object'
import { PROVIDER } from '../playback-aggregates'
import { addonAddress } from './address'
import { stremioAddon, type Addon } from './stremio'

/** No play waits longer than this for an addon, in milliseconds. */
const LONGEST_TIMEOUT = 60_000

/** `Mico-Leão Dublado (BR)` as `mico-leao-dublado-br`: an addon's name goes into the
 * logs and into the counts of how its files play, which take nothing else
 * (`playbackOutcomeOf`). */
const nameOf = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The address the addon's streams are under: the one given, with or without
 * the `manifest.json` or the last `/`. */
function baseOf(url: unknown) {
  const parsed = typeof url === 'string' ? URL.parse(url.trim()) : null
  if (!parsed || parsed.username || parsed.password) return
  const base = parsed.href.replace(/\/(?:manifest\.json)?$/, '') + '/'
  return addonAddress(base) ? base : undefined
}

const validTimeout = (ms: unknown): ms is number | undefined =>
  ms === undefined ||
  (Number.isSafeInteger(ms) &&
    (ms as number) > 0 &&
    (ms as number) <= LONGEST_TIMEOUT)

const validWarm = (warm: unknown): warm is boolean | undefined =>
  warm === undefined || typeof warm === 'boolean'

const OWNER_ACCOUNT =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

const validOwner = (account: unknown): account is string | undefined =>
  account === undefined ||
  (typeof account === 'string' && OWNER_ACCOUNT.test(account))

/** What an entry may leave out, or why what it says is not valid. */
function optionsOf(entry: Record<string, unknown>) {
  const { timeoutMs: timeout, warm, ownerAccount } = entry
  if (!validTimeout(timeout))
    return `its timeoutMs is not a whole number from 1 to ${LONGEST_TIMEOUT}`
  if (!validWarm(warm)) return 'its warm is not true or false'
  if (!validOwner(ownerAccount)) return 'invalid owner account'
  return { timeout, warm, ownerAccount }
}

/** The addon an entry describes, or why it is none. */
function addonOf(entry: unknown): Addon | string {
  if (!object(entry)) return 'it is not an object'
  if (typeof entry.name !== 'string' || !entry.name.trim())
    return 'it has no name'
  // An address there by mistake may carry a key, and the name is in the log.
  if (entry.name.includes('/')) return 'its name has a /'
  const name = nameOf(entry.name)
  if (!PROVIDER.test(name))
    return 'its name has no letter from a to z nor digit, or more than 64 characters'
  const base = baseOf(entry.url)
  if (!base)
    return 'its url is not an http(s) address without user, query or fragment'
  const options = optionsOf(entry)
  return typeof options === 'string'
    ? options
    : stremioAddon(name, base, options)
}

/** The entries of `list`, or none when it is not a JSON array. */
function entriesOf(list: string): unknown[] {
  try {
    const entries: unknown = JSON.parse(list)
    if (Array.isArray(entries)) return entries
    console.warn('FILMES_ADDONS is ignored: it is not an array.')
  } catch {
    // The parser's message quotes the text, addresses included.
    console.warn('FILMES_ADDONS is ignored: it is not valid JSON.')
  }
  return []
}

/** `known` and, after them, the addons of `list`, the value of
 * `FILMES_ADDONS`. The first addon of a name keeps it. */
export function withConfigured(
  known: readonly Addon[],
  list: string | undefined,
): readonly Addon[] {
  const addons = [...known]
  if (!list?.trim()) return addons
  for (const [index, entry] of entriesOf(list).entries()) {
    const addon = addonOf(entry)
    const problem =
      typeof addon !== 'string' && addons.some((a) => a.name === addon.name)
        ? 'another addon has its name'
        : addon
    if (typeof problem === 'string')
      console.warn(`FILMES_ADDONS[${index}] is ignored: ${problem}.`)
    else addons.push(problem)
  }
  return addons
}
