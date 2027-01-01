// What #1943 adds to the external subtitles of a file: the ones found only by
// the title's IMDb id come aligned, text to text, to one that matched the
// file's hash, and the viewer's manual delay is kept per file, so the phone,
// the TV and the browser show the same timing. Both live beside the found
// subtitles (store.ts), in tables of their own.
import { createHash } from 'node:crypto'
import { fittedTo, placedLines, spans, startsAsLines, type Span } from './align'
import type { Placement } from './fit'
import {
  fileKey,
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
import { keepByMatch, keptStarts, keptTime } from './kept-times'
import { embeddedSubtitle } from './local'
import { referenceFor, sameRelease } from './release-match'
import { agreement } from './same-release'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS subtitle_syncs (
    id        TEXT PRIMARY KEY,
    subtitle  TEXT NOT NULL,
    reference TEXT NOT NULL,
    vtt       TEXT,
    file      TEXT
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS subtitle_delays (
    file    TEXT PRIMARY KEY,
    delay   INTEGER NOT NULL,
    updated INTEGER NOT NULL
) WITHOUT ROWID;
`

function syncStore(path?: string) {
  const db = openBeside(SCHEMA, path)
  // The file the reference is of (#5463), which the tables from before lack.
  if (
    !db
      .prepare('PRAGMA table_info(subtitle_syncs)')
      .all()
      .some((c) => c.name === 'file')
  )
    db.exec('ALTER TABLE subtitle_syncs ADD COLUMN file TEXT')
  const sync = db.prepare(
    'SELECT subtitle, reference, file, vtt FROM subtitle_syncs WHERE id = ?',
  )
  const offer = db.prepare(
    'INSERT OR IGNORE INTO subtitle_syncs (id, subtitle, reference, file) VALUES (?, ?, ?, ?)',
  )
  const keep = db.prepare('UPDATE subtitle_syncs SET vtt = ? WHERE id = ?')
  const delay = db.prepare('SELECT delay FROM subtitle_delays WHERE file = ?')
  const save = db.prepare(
    'INSERT OR REPLACE INTO subtitle_delays (file, delay, updated) VALUES (?, ?, ?)',
  )
  return {
    close: () => db.close(),
    sync: (id: string) =>
      sync.get(id) as
        | {
            subtitle: string
            reference: string
            file: string | null
            vtt: string | null
          }
        | undefined,
    offer: (
      id: string,
      subtitle: string,
      reference: string,
      file: string | null,
    ) => void offer.run(id, subtitle, reference, file),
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
  shared?.close()
  shared = syncStore(path)
}

/** The subtitle of this very file the others align to: a hash-matched one in
 * the list, else one in English, which most releases carry, else the file's
 * own embedded track its device sent (#1945). */
async function referenceOf(
  query: SubtitleQuery,
  listed: Listed[],
  asker: ForHousehold | undefined,
) {
  const own = listed.find((s) => s.match === 'hash')
  if (own || !query.hash) return own
  // A multilingual batch already includes its references. Another lookup
  // could stall the initial batch and spend a search outside its budget.
  const english = asker ? await findSubtitles(query, 'en', asker) : []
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

/** The address `subtitle` is served at, aligned to `reference`: an id, the
 * sets of ids that have to agree, or what was kept of the file (`Kept`). With
 * the `file` a reference was matched to, the time it gives is kept for it; with
 * that of a kept time, it is asked again by the file's own lines. The
 * 2: what was kept before #5459 had one shift for every cut. */
function alignedTo<T extends Listed>(
  subtitle: T,
  reference: string,
  file: string | null = null,
) {
  const address = offered(subtitle.id, reference, file)
  return { ...subtitle, ...address, raw: subtitle.url }
}

function offered(
  subtitle: string,
  reference: string,
  file: string | null = null,
) {
  const id = createHash('sha256')
    .update(`sync 2 ${subtitle} ${reference}`)
    .digest('hex')
    .slice(0, 32)
  store().offer(id, subtitle, reference, file)
  return { id, url: `/api/legendas/${id}.vtt` }
}

/** What a kept time is served by (#5463): where the lines go, or the times of
 * the file's own lines, under an id that changes with them. */
type Kept = { time: Placement } | { startsOf: string; id: string }

type Synced<T> = T & { synced?: true; raw?: string; kept?: true }

const stays = ({ ratio, pieces }: Placement) =>
  ratio === 1 && pieces.every((p) => p.offset === 0)

/** `subtitle` in the time kept for the file. `synced` once nobody has to check
 * it; until then the players do, as they do a guess. */
function inKeptTime<T extends Listed>(
  file: string,
  subtitle: T,
  { placement, sure }: NonNullable<ReturnType<typeof keptTime>>,
): Synced<T> {
  if (stays(placement) && !sure) return { ...subtitle, kept: true }
  const kept: Kept = { time: placement }
  return {
    ...alignedTo(subtitle, JSON.stringify(kept), file),
    ...(sure ? { synced: true as const } : { fps: undefined }),
    kept: true,
  }
}

/** By what the file itself said: the time kept of this subtitle or, of another
 * one, its lines fitted to the file's own (`starts`) as they are first asked
 * for. Lines that are the word of one Casa go after a time that is sure. */
function byFile<T extends Listed>(
  file: string,
  subtitle: T,
  starts: ReturnType<typeof keptStarts>,
) {
  const time = keptTime(file, subtitle.id)
  if (
    time &&
    (starts?.sure ? time.byFile && time.sure : time.byFile || time.sure)
  )
    return inKeptTime(file, subtitle, time)
  if (!starts) return undefined
  const kept: Kept = { startsOf: file, id: starts.id }
  return { ...alignedTo(subtitle, JSON.stringify(kept)), fps: undefined }
}

/** The list with each subtitle found only by the title served in the time the
 * file's own lines gave (#5463), or aligned to one of this very file, and said
 * to be `synced`. What one Casa alone said of the file goes after a subtitle
 * that a provider matched to it. Without one, in the time kept from another reference, or
 * aligned to those made for the same kind of release, if they agree (#5461): a
 * guess the audio still checks, so it goes without `synced`, and without its
 * frame rate, which the alignment may have changed. `raw` keeps its own timing,
 * for Desfazer (#2048). */
export async function syncedSubtitles<T extends Listed>(
  query: SubtitleQuery,
  listed: T[],
  asker: ForHousehold | undefined,
): Promise<Synced<T>[]> {
  if (!listed.some((s) => s.match === 'imdb')) return listed
  const file = fileKey(query)
  const done = new Map<string, Synced<T>>()
  /** Fills what is left by `find`; false once nothing is. */
  const more = (find: (subtitle: T) => Synced<T> | undefined) => {
    const left = listed.filter((s) => s.match === 'imdb' && !done.has(s.id))
    for (const subtitle of left) {
      const found = find(subtitle)
      if (found) done.set(subtitle.id, found)
    }
    return listed.some((s) => s.match === 'imdb' && !done.has(s.id))
  }
  const answer = () => listed.map((s) => done.get(s.id) ?? s)

  const starts = file === null ? null : keptStarts(file)
  const byLines = () =>
    more((s) => (file === null ? undefined : byFile(file, s, starts)))
  if (starts?.sure && !byLines()) return answer()
  const reference = await referenceOf(query, listed, asker)
  // The file's own track came from a device, which may say anything.
  const matched = reference?.provider === 'embedded' ? null : file
  const byReference = ({ id }: Listed) =>
    more((s) =>
      s.id === id
        ? undefined
        : { ...alignedTo(s, id, matched), synced: true as const },
    )
  if (reference && matched) byReference(reference)
  if (!byLines()) return answer()
  if (reference) {
    byReference(reference)
    return answer()
  }
  const left = more((s) => {
    const time = file === null ? null : keptTime(file, s.id)
    return time ? inKeptTime(file!, s, time) : undefined
  })
  if (!left) return answer()
  const { nearest, all } = await sameKind(query)
  more((s) => {
    // The source alone says less than its own name does.
    const own = sameRelease(query.release ?? '', s.release)
    const sets = (own ? [nearest] : [nearest, all]).filter((x) => x.length > 1)
    return sets.length
      ? { ...alignedTo(s, JSON.stringify(sets)), fps: undefined }
      : undefined
  })
  return answer()
}

/** The id of the lines as they were found, of what is served under `id`. */
export const foundUnder = (id: string) => store().sync(id)?.subtitle ?? id

/** The address of the subtitle found as `id` with its lines at `time`. */
export const addressInTime = (id: string, time: Placement) =>
  offered(id, JSON.stringify({ time } satisfies Kept)).url

/** The WebVTT served under `id`, aligned or as found, without a download: the
 * lines a player shows, which the sync by the audio fits. */
export function keptServed(id: string) {
  const sync = store().sync(id)
  if (!sync) return keptSubtitle(id)
  const found = sync.vtt ?? keptSubtitle(sync.subtitle)
  const time = keptPlacement(sync.reference)
  return found !== null && time ? placedLines(found, time) : found
}

/** When the lines of a reference show, null when it cannot be read; `settled`
 * when asking again would say the same. */
type Reference = { lines: Span[] | null; settled: boolean }

/** The first of the sets of a kept reference that agrees. */
async function agreedReference(sets: string[][]): Promise<Reference> {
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
    if (verdict === 'agree') return { lines: spans(read[0]!), settled: true }
  }
  return { lines: null, settled: [...files.values()].every((f) => f !== null) }
}

/** The lines of those made for the same kind of release, when they agree. */
export async function agreedLines(query: SubtitleQuery) {
  const { nearest, all } = await sameKind(query)
  const sets = [nearest, all].filter((set) => set.length > 1)
  return sets.length ? (await agreedReference(sets)).lines : null
}

/** What the kept `reference` stands for. */
async function referenceLines(reference: string): Promise<Reference> {
  if (reference.startsWith('['))
    return agreedReference(JSON.parse(reference) as string[][])
  if (reference.startsWith('{')) {
    const kept = JSON.parse(reference) as Kept
    const own = 'startsOf' in kept ? keptStarts(kept.startsOf) : null
    // Other times took their place: the next list has another address.
    const same = 'startsOf' in kept && own?.id === kept.id
    return {
      lines: same ? startsAsLines(own!.starts) : null,
      settled: false,
    }
  }
  const vtt = await subtitleFile(reference)
  return { lines: vtt === null ? null : spans(vtt), settled: false }
}

/** Where a kept time puts the lines; undefined for another reference. */
function keptPlacement(reference: string) {
  if (!reference.startsWith('{')) return undefined
  const kept = JSON.parse(reference) as Kept
  return 'time' in kept ? kept.time : undefined
}

/** A subtitle with a kept time, by the file's own lines around `from`; none
 * when nobody sent them, or they do not say. */
async function askedAgain(
  { file }: { file: string | null },
  { vtt }: Served,
  from: number,
) {
  const own = file === null ? null : keptStarts(file)
  if (!own) return undefined
  const again = await fittedTo(startsAsLines(own.starts), vtt, from)
  return again.fit.answer === 'unsure' ? undefined : again.vtt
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
  const time = keptPlacement(sync.reference)
  if (time) {
    const found = servedAs(await subtitleOrNext(sync.subtitle))
    // The time is of these lines, not of those of another source.
    if (!found?.final) return found
    const again = from !== undefined && (await askedAgain(sync, found, from))
    return { ...found, vtt: again || placedLines(found.vtt, time) }
  }
  // The reference is the file's own or none: another source's has no known
  // timing.
  const [found, reference] = await Promise.all([
    subtitleOrNext(sync.subtitle),
    referenceLines(sync.reference),
  ])
  const incoming = servedAs(found)
  if (incoming === null || (reference.lines === null && !reference.settled))
    return incoming && { ...incoming, final: false }
  if (reference.lines === null) {
    if (from === undefined && incoming.final) store().keep(id, incoming.vtt)
    return incoming
  }
  const { vtt, fit } = await fittedTo(reference.lines, incoming.vtt, from)
  if (from === undefined && incoming.final) {
    store().keep(id, vtt)
    if (sync.file) keepByMatch(sync.file, sync.subtitle, fit)
  }
  return { ...incoming, vtt }
}

/** The most a delay moves the subtitles, either way: the players' own cap. */
const MAX_DELAY = 10_000

/** A delay the players may save: whole tenths of a second, within the cap. */
const validDelay = (delay: unknown): delay is number =>
  Number.isInteger(delay) &&
  Math.abs(delay as number) <= MAX_DELAY &&
  (delay as number) % 100 === 0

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
