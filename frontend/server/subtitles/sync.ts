// What #1943 adds to the external subtitles of a file: the ones found only by
// the title's IMDb id come aligned, text to text, to one that matched the
// file's hash, and the viewer's manual delay is kept per file, so the phone,
// the TV and the browser show the same timing. Both live beside the found
// subtitles (store.ts), in tables of their own.
import { createHash } from 'node:crypto'
import { spans, synced } from './align'
import {
  findSubtitles,
  keptSubtitle,
  openBeside,
  servedAs,
  sharedSubtitles,
  subtitleFile,
  subtitleOrNext,
  type ForHousehold,
  type Served,
  type Subtitle,
  type SubtitleQuery,
} from './index'
import { embeddedSubtitle } from './local'
import { referenceFor, sameRelease } from './release-match'
import { agreement } from './same-release'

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

/** The subtitle of this very file the others align to: a hash-matched one in
 * the list, else one in English, which most releases carry, else the file's
 * own embedded track its device sent (#1945). */
async function referenceOf(
  query: SubtitleQuery,
  listed: Listed[],
  asker: ForHousehold,
) {
  const own = listed.find((s) => s.match === 'hash')
  if (own || !query.hash) return own
  const english = await findSubtitles(query, 'en', asker)
  return english.find((s) => s.match === 'hash') ?? embeddedSubtitle(query)
}

/** The most subtitles downloaded to see whether they agree. */
const REFERENCES = 6

/** The ones made for the same kind of release (#5461), by id: the nearest, of
 * the same group or service, and all, with those of the same source.
 * Languages take turns, since those of one are often copies. */
async function sameKind(query: SubtitleQuery) {
  if (!query.release) return { nearest: [], all: [] }
  const nth = new Map<string, number>()
  const found = (await sharedSubtitles(query)).flatMap((s) => {
    const kind = referenceFor(query.release!, s.release)
    if (!kind || s.match !== 'imdb') return []
    const language = `${kind} ${s.language}`
    const turn = nth.get(language) ?? 0
    nth.set(language, turn + 1)
    return [{ id: s.id, kind, turn }]
  })
  const near = (s: (typeof found)[number]) => (s.kind === 'release' ? 0 : 1)
  const asked = found
    .sort((a, b) => near(a) - near(b) || a.turn - b.turn)
    .slice(0, REFERENCES)
  const ids = (set: typeof found) => set.map((s) => s.id)
  const nearest = ids(asked.filter((s) => s.kind === 'release'))
  return { nearest, all: ids(asked) }
}

/** A subtitle as a list gives it: found, or translated (#1944). */
type Listed = Omit<Subtitle, 'match'> & { match: string }

/** The address `subtitle` is served at, aligned to `reference`: an id, or the
 * sets of ids that have to agree. The 2: what was kept before #5459 had one
 * shift for every cut. */
function alignedTo<T extends Listed>(subtitle: T, reference: string) {
  const id = createHash('sha256')
    .update(`sync 2 ${subtitle.id} ${reference}`)
    .digest('hex')
    .slice(0, 32)
  store().offer(id, subtitle.id, reference)
  return { ...subtitle, id, url: `/api/legendas/${id}.vtt`, raw: subtitle.url }
}

/** The list with each subtitle found only by the title served aligned to one
 * of this very file, and said to be `synced`. Without one, to those made for
 * the same kind of release, if they agree (#5461): a guess the audio still
 * checks, so it goes without `synced`, and without its frame rate, which the
 * alignment may have changed. `raw` keeps its own timing, for Desfazer
 * (#2048). */
export async function syncedSubtitles<T extends Listed>(
  query: SubtitleQuery,
  listed: T[],
  asker: ForHousehold,
): Promise<(T & { synced?: true; raw?: string })[]> {
  if (!listed.some((s) => s.match === 'imdb')) return listed
  const reference = await referenceOf(query, listed, asker)
  if (reference)
    return listed.map((subtitle) =>
      subtitle.match !== 'imdb' || subtitle.id === reference.id
        ? subtitle
        : { ...alignedTo(subtitle, reference.id), synced: true as const },
    )
  const { nearest, all } = await sameKind(query)
  return listed.map((subtitle) => {
    if (subtitle.match !== 'imdb') return subtitle
    // The source alone says less than its own name does.
    const own = sameRelease(query.release ?? '', subtitle.release)
    const sets = (own ? [nearest] : [nearest, all]).filter((s) => s.length > 1)
    return sets.length
      ? { ...alignedTo(subtitle, JSON.stringify(sets)), fps: undefined }
      : subtitle
  })
}

/** The set of `reference` for lines moved by the file's own times. */
const BY_FILE = 'file'

/** Keeps `vtt`, the subtitle served as `id` with its lines moved by the file's
 * own times (#5449), and gives its address. It goes with the found one. */
export function keepMoved(id: string, vtt: string) {
  const own = store().sync(id)?.subtitle ?? id
  const moved = createHash('sha256')
    .update(`moved ${own} ${vtt}`)
    .digest('hex')
    .slice(0, 32)
  store().offer(moved, own, BY_FILE)
  store().keep(moved, vtt)
  return `/api/legendas/${moved}.vtt`
}

/** The WebVTT served under `id`, aligned or as found, without a download: the
 * lines a player shows, which the sync by the audio fits. */
export function keptServed(id: string) {
  const sync = store().sync(id)
  return sync ? (sync.vtt ?? keptSubtitle(sync.subtitle)) : keptSubtitle(id)
}

/** The file the kept `reference` stands for: one, or the first of a set that
 * agrees; `settled` when asking again would say the same. */
async function referenceFile(reference: string) {
  if (!reference.startsWith('['))
    return { vtt: await subtitleFile(reference), settled: false }
  const sets = JSON.parse(reference) as string[][]
  const files = new Map(
    await Promise.all(
      [...new Set(sets.flat())].map(
        async (id) => [id, await subtitleFile(id)] as const,
      ),
    ),
  )
  for (const set of sets) {
    const read = set.flatMap((id) => files.get(id) ?? [])
    const verdict = await agreement(read.map(spans))
    console.info('subtitles of the same release', verdict, read.length)
    if (verdict === 'agree') return { vtt: read[0]!, settled: true }
  }
  return { vtt: null, settled: [...files.values()].every((f) => f !== null) }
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
  const settled = from === undefined || sync.reference === BY_FILE
  if (sync.vtt !== null && settled) return { vtt: sync.vtt, final: true }
  // The reference is the file's own or none: another source's has no known
  // timing.
  const [found, reference] = await Promise.all([
    subtitleOrNext(sync.subtitle),
    referenceFile(sync.reference),
  ])
  const incoming = servedAs(found)
  if (incoming === null || (reference.vtt === null && !reference.settled))
    return incoming && { ...incoming, final: false }
  const vtt =
    reference.vtt === null
      ? incoming.vtt
      : await synced(reference.vtt, incoming.vtt, from)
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
      ? await syncedSubtitles(query, subtitles, asker)
      : subtitles,
  }
  return saved === null ? answer : { ...answer, delay: saved }
}
