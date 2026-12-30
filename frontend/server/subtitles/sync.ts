// What #1943 adds to the external subtitles of a file: the ones found only by
// the title's IMDb id come aligned, text to text, to one that matched the
// file's hash, and the viewer's manual delay is kept per file, so the phone,
// the TV and the browser show the same timing. Both live beside the found
// subtitles (store.ts), in tables of their own.
import { createHash } from 'node:crypto'
import { synced } from './align'
import {
  findSubtitles,
  keptSubtitle,
  openBeside,
  servedAs,
  subtitleFile,
  subtitleOrNext,
  type ForHousehold,
  type Served,
  type Subtitle,
  type SubtitleQuery,
} from './index'
import { embeddedSubtitle } from './local'
import { releaseScore, sameRelease } from './release-match'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS subtitle_syncs (
    id        TEXT PRIMARY KEY,
    subtitle  TEXT NOT NULL,
    reference TEXT NOT NULL,
    vtt       TEXT
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS subtitle_delays (
    file    TEXT PRIMARY KEY,
    delay   INTEGER NOT NULL,
    updated INTEGER NOT NULL
) WITHOUT ROWID;
`

function syncStore(path?: string) {
  const db = openBeside(SCHEMA, path)
  const sync = db.prepare(
    'SELECT subtitle, reference, vtt FROM subtitle_syncs WHERE id = ?',
  )
  const offer = db.prepare(
    'INSERT OR IGNORE INTO subtitle_syncs (id, subtitle, reference) VALUES (?, ?, ?)',
  )
  const keep = db.prepare('UPDATE subtitle_syncs SET vtt = ? WHERE id = ?')
  const delay = db.prepare('SELECT delay FROM subtitle_delays WHERE file = ?')
  const save = db.prepare(
    'INSERT OR REPLACE INTO subtitle_delays (file, delay, updated) VALUES (?, ?, ?)',
  )
  return {
    sync: (id: string) =>
      sync.get(id) as
        | { subtitle: string; reference: string; vtt: string | null }
        | undefined,
    offer: (id: string, subtitle: string, reference: string) =>
      void offer.run(id, subtitle, reference),
    keep: (id: string, vtt: string) => void keep.run(vtt, id),
    delay: (file: string) =>
      (delay.get(file) as { delay: number } | undefined)?.delay,
    save: (file: string, ms: number) => void save.run(file, ms, Date.now()),
  }
}

let shared: ReturnType<typeof syncStore> | undefined
const store = () => (shared ??= syncStore())

/** Starts from an empty store: for tests. */
export function forgetSync(path = ':memory:') {
  shared = syncStore(path)
}

/** The subtitle the others align to: a hash-matched one in the list, else
 * one in English, which most releases carry, else the file's own embedded
 * track its device sent (#1945). Without those, the one made for the same
 * release as the file (#2640), in the list, else in English. */
async function referenceOf(
  query: SubtitleQuery,
  listed: Listed[],
  asker: ForHousehold | undefined,
) {
  const own = listed.find((s) => s.match === 'hash')
  if (own || !(query.hash || query.release)) return own
  // A multilingual batch already includes its references. Another lookup
  // could stall the initial batch and spend a search outside its budget.
  const english = asker ? await findSubtitles(query, 'en', asker) : []
  const matched = query.hash
    ? (english.find((s) => s.match === 'hash') ?? embeddedSubtitle(query))
    : null
  return matched ?? sameReleaseOf(query.release, [...listed, ...english])
}

/** The title-matched subtitle whose release matches the file's best, when
 * one is of the same release. */
function sameReleaseOf(release: string | undefined, subtitles: Listed[]) {
  if (!release) return undefined
  const score = (s: Listed) => releaseScore(release, s.release)
  return subtitles
    .filter((s) => s.match === 'imdb' && sameRelease(release, s.release))
    .reduce<Listed | undefined>(
      (best, s) => (best && score(best) >= score(s) ? best : s),
      undefined,
    )
}

/** A subtitle as a list gives it: found, or translated (#1944). */
type Listed = Omit<Subtitle, 'match'> & { match: string }

/** The list with each subtitle found only by the title served aligned to a
 * hash-matched one, or to one of the same release (#2640); `raw` keeps its
 * own timing, for Desfazer (#2048). `synced` says the reference is of this
 * very file. A release name is a guess: aligned to one, a subtitle starts
 * nearer, but the audio still syncs it, so it goes without `synced`, and
 * without its frame rate, which the alignment may have changed. */
export async function syncedSubtitles<T extends Listed>(
  query: SubtitleQuery,
  listed: T[],
  asker: ForHousehold | undefined,
): Promise<(T & { synced?: true; raw?: string })[]> {
  if (!listed.some((s) => s.match === 'imdb')) return listed
  const reference = await referenceOf(query, listed, asker)
  if (!reference) return listed
  return listed.map((subtitle) => {
    if (subtitle.match !== 'imdb' || subtitle.id === reference.id)
      return subtitle
    const id = createHash('sha256')
      .update(`sync ${subtitle.id} ${reference.id}`)
      .digest('hex')
      .slice(0, 32)
    store().offer(id, subtitle.id, reference.id)
    const url = `/api/legendas/${id}.vtt`
    const aligned = { ...subtitle, id, url, raw: subtitle.url }
    return reference.match === 'hash'
      ? { ...aligned, synced: true as const }
      : { ...aligned, fps: undefined }
  })
}

/** The WebVTT served under `id`, aligned or as found, without a download: the
 * lines a player shows, which the sync by the audio fits. */
export function keptServed(id: string) {
  const sync = store().sync(id)
  return sync ? (sync.vtt ?? keptSubtitle(sync.subtitle)) : keptSubtitle(id)
}

/** A subtitle's WebVTT by the id the players got: an aligned one is
 * downloaded with its reference and aligned the first time anyone asks. When
 * the reference cannot be read, it is served as found, and asked again.
 * With `from` (ms), Sincronizar de novo (#2048): aligned again around that
 * time, for whoever asked, and not kept; neither is one another source stood
 * in for (#2653). */
export async function servedSubtitle(
  id: string,
  from?: number,
): Promise<Served | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null
  const sync = store().sync(id)
  if (!sync) return subtitleOrNext(id).then(servedAs)
  if (sync.vtt !== null && from === undefined)
    return { vtt: sync.vtt, final: true }
  // The reference is the file's own or none: another source's has no known
  // timing.
  const [found, reference] = await Promise.all([
    subtitleOrNext(sync.subtitle),
    subtitleFile(sync.reference),
  ])
  const incoming = servedAs(found)
  if (incoming === null || reference === null)
    return incoming && { ...incoming, final: false }
  const vtt = synced(reference, incoming.vtt, from)
  if (from === undefined && incoming.final) store().keep(id, vtt)
  return { ...incoming, vtt }
}

/** The most a delay moves the subtitles, either way: the players' own cap. */
const MAX_DELAY = 10_000

/** A delay the players may save: whole tenths of a second, within the cap. */
const validDelay = (delay: unknown): delay is number =>
  Number.isInteger(delay) &&
  Math.abs(delay as number) <= MAX_DELAY &&
  (delay as number) % 100 === 0

const fileKey = ({ hash, size }: SubtitleQuery) =>
  hash && size ? `${hash}-${size}` : null

/** The delay saved for the file, in ms; 0 when there is none. Null without
 * the file's hash: the delay is saved per file, never per title. */
export function fileDelay(query: SubtitleQuery) {
  const file = fileKey(query)
  return file === null ? null : (store().delay(file) ?? 0)
}

/** Saves the delay of the file: any device that plays it shows its subtitles
 * this much later (earlier when negative). */
export function saveDelay(query: SubtitleQuery, delay: number) {
  const file = fileKey(query)
  if (file === null || !validDelay(delay)) return false
  store().save(file, delay)
  return true
}

/** Marks the title matches made for the release that plays (#2640), which the
 * players say in the list (#3549). */
const markRelease = <T extends Listed>({ release }: SubtitleQuery, list: T[]) =>
  list.map((subtitle): T & { sameRelease?: true } =>
    release &&
    subtitle.match === 'imdb' &&
    sameRelease(release, subtitle.release)
      ? { ...subtitle, sameRelease: true }
      : subtitle,
  )

/** The answer to a player's `legendas`: with `delay`, saves it for the file
 * (null when it cannot: no hash, or not a delay); otherwise the subtitles
 * `list` gives, aligned unless `autosync` is off (#2048), and the delay
 * saved for the file, when the player read its hash. A reference the list
 * lacks is looked up for `asker`'s Casa. */
export async function subtitleAnswer<T extends { subtitles: Listed[] }>(
  query: SubtitleQuery,
  delay: unknown,
  asker: ForHousehold,
  list: () => Promise<T>,
  autosync = true,
) {
  if (delay !== undefined)
    return saveDelay(query, delay as number) ? { delay } : null
  const saved = fileDelay(query)
  const found = await list()
  const subtitles = markRelease(query, found.subtitles)
  const answer = {
    ...found,
    subtitles: autosync
      ? await syncedSubtitles(
          query,
          subtitles,
          'coverage' in found ? undefined : asker,
        )
      : subtitles,
  }
  return saved === null ? answer : { ...answer, delay: saved }
}
