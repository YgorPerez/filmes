// The time of a subtitle in a file, once something of that very file confirmed
// it (#5463): the next one to open the file, in any Casa, has it from the first
// line. Beside the found subtitles (store.ts), as the manual delay is: it is no
// user data (ADR 0010), says nothing of who played, and has no date.
//
// Every device may send times, so nothing is taken on its word:
//
// - the server fits the lines itself, and keeps only what holds all the film;
// - what one Casa said is shown to the others but not called `synced`: their
//   players check it, and a second Casa that finds the same confirms it;
// - one that finds another time takes a confirmation away, and the time goes
//   with the last one. A Casa counts once for each time until the server starts
//   again; that is only in memory;
// - what the server read itself needs no second one, and no Casa takes it away.
//   It is said by who has a reference no Casa could make: `keepRead`, of a file
//   of a debrid (file-reference.ts), and `keepByMatch`, of a subtitle that a
//   provider has for the hash. All else goes with the Casa that said it, and a
//   time already kept is the word of nobody new.
import { createHash } from 'node:crypto'
import { deflateSync, inflateSync } from 'node:zlib'
import { spans, type Span } from './align'
import { type Fit, fitTimes, type Placement, placed } from './fit'
import { keptSubtitle, openBeside, subtitleKey } from './index'

/** By what a time was confirmed: all the lines of the file, those a player had
 * read of it, a subtitle matched to it, or its speech. The first is the
 * strongest. */
const RANKS = { own: 4, lines: 3, match: 2, speech: 1 }
type KeptTime = Placement & {
  by: keyof typeof RANKS
  evidence: number
  /** The stretch of the subtitle, in its own time, that was compared. */
  covers: [from: number, to: number]
  /** The Casas that found it. The one of `own` is that of the lines. */
  votes: number
}
type FileTimes = {
  /** When the lines of one track of the file start, in ms. */
  starts: number[] | null
  votes: number
  /** By `subtitleKey`. */
  times: Record<string, KeptTime>
}

/** Who confirmed it: a Casa's player, or this server, which read the file. */
export type Teller = { household: string } | 'server'

/** The vote of the server, which no Casa's takes away. */
const SERVER = 1000
/** The votes that make a time `synced`: nobody checks it any more. */
const ENOUGH = 2

/** The files kept; the first ones learned leave first. About 6 KB each. */
const MOST_FILES = 10_000
const MOST_SUBTITLES = 60
const MOST_STARTS = 6000
/** The times one Casa may confirm until the server starts again. */
const MOST_TOLD = 300
const MOST_CASAS = 5000

const SCHEMA = `
CREATE TABLE IF NOT EXISTS file_times (
    file   TEXT NOT NULL UNIQUE,
    starts BLOB,
    votes  INTEGER NOT NULL,
    times  TEXT NOT NULL
) STRICT;
`

function timesStore(path?: string) {
  const db = openBeside(SCHEMA, path)
  const get = db.prepare(
    'SELECT starts, votes, times FROM file_times WHERE file = ?',
  )
  const put = db.prepare(
    `INSERT INTO file_times (file, starts, votes, times) VALUES (?, ?, ?, ?)
     ON CONFLICT (file) DO UPDATE SET
       starts = excluded.starts, votes = excluded.votes, times = excluded.times`,
  )
  const trim = db.prepare(
    'DELETE FROM file_times WHERE rowid <= (SELECT max(rowid) FROM file_times) - ?',
  )
  function read(file: string): FileTimes {
    const row = get.get(file) as
      | { starts: Uint8Array | null; votes: number; times: string }
      | undefined
    return row
      ? {
          starts: row.starts && unpacked(row.starts),
          votes: row.votes,
          times: JSON.parse(row.times) as FileTimes['times'],
        }
      : { starts: null, votes: 0, times: {} }
  }
  return {
    read,
    close: () => db.close(),
    /** Another process may write the same file: read and written as one. */
    change(file: string, next: (now: FileTimes) => FileTimes) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const { starts, votes, times } = next(read(file))
        const kept = Object.entries(times).slice(-MOST_SUBTITLES)
        put.run(
          file,
          starts && packed(starts),
          votes,
          JSON.stringify(Object.fromEntries(kept)),
        )
        trim.run(MOST_FILES)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
}

/** Kept as the time from each to the next, which packs to some 2 bytes. */
const packed = (starts: number[]) =>
  deflateSync(JSON.stringify(starts.map((at, i) => at - (starts[i - 1] ?? 0))))

function unpacked(blob: Uint8Array) {
  let at = 0
  const steps = JSON.parse(inflateSync(blob).toString()) as number[]
  return steps.map((step) => (at += step))
}

let shared: ReturnType<typeof timesStore> | undefined
const store = () => (shared ??= timesStore())

/** What each Casa confirmed since the server started, never written down. */
const told = new Map<string, Set<string>>()

/** Starts from an empty store, or the one at `path`: for tests. */
export function forgetTimes(path = ':memory:') {
  shared?.close()
  shared = timesStore(path)
  told.clear()
}

/** What the word of `teller` counts for: 0 when it already did, and null when
 * it said more than anybody watches. */
function voteOf(teller: Teller, what: string) {
  if (teller === 'server') return SERVER
  const before = told.get(teller.household) ?? new Set()
  if (before.has(what)) return 0
  if (before.size >= MOST_TOLD) return null
  told.set(teller.household, before.add(what))
  if (told.size > MOST_CASAS) told.delete(told.keys().next().value!)
  return 1
}

type Sure = Exclude<Fit, { answer: 'unsure' }>

export const placementOf = (fit: Sure): Placement =>
  fit.answer === 'right'
    ? { ratio: 1, pieces: [{ from: 0, offset: 0 }] }
    : { ratio: fit.ratio, pieces: fit.pieces }

const HOUR = 3_600_000
/** The furthest a line may go off where nothing was compared, in ms. */
const OFF = 500

/** Whether the fit holds for all the lines: another rate that explains the
 * part compared takes none of the others far (`drift`). */
export function holds(fit: Fit, own: Span[]): fit is Sure {
  if (fit.answer === 'unsure') return false
  const starts = own.map((l) => l.start)
  const [from, to] = fit.covers
  const outside = Math.max(from - Math.min(...starts), Math.max(...starts) - to)
  return (fit.drift * Math.max(0, outside)) / HOUR <= OFF
}

/** Whether two times put the lines between `from` and `to` in one place. */
function alike(
  one: Placement,
  other: Placement,
  [from, to]: KeptTime['covers'],
) {
  const points = Array.from({ length: 21 }, (_, i) =>
    Math.round(from + ((to - from) * i) / 20),
  )
  const apart = points.filter((at) => {
    const [a, b] = [placed(one, at), placed(other, at)]
    return a === null || b === null ? a !== b : Math.abs(a - b) > OFF
  })
  // Two readings of one cut can begin it at different lines.
  return apart.length <= 1
}

/** The time to keep when `next` puts the lines elsewhere than `now`: the one
 * of the higher rank, or the one with more votes left. */
function disputed(
  now: KeptTime,
  next: KeptTime,
  vote: number,
  rank: number,
): KeptTime {
  if (rank > 0) return { ...next, votes: vote }
  if (rank < 0 || !vote) return now
  return now.votes > vote
    ? { ...now, votes: now.votes - vote }
    : { ...next, votes: vote }
}

/** The time to keep of a subtitle that had `now`, once `next` was found. */
function better(
  now: KeptTime | undefined,
  next: KeptTime,
  vote: number,
): KeptTime {
  if (!now) return { ...next, votes: vote }
  // Neither one that puts the lines elsewhere nor one of a stronger kind.
  if (now.votes >= SERVER && vote < SERVER) return now
  const both: KeptTime['covers'] = [
    Math.max(now.covers[0], next.covers[0]),
    Math.min(now.covers[1], next.covers[1]),
  ]
  const agree = both[0] < both[1] && alike(now, next, both)
  const rank = RANKS[next.by] - RANKS[now.by]
  if (!agree) return disputed(now, next, vote, rank)
  const votes = Math.min(SERVER, now.votes + vote)
  const more = rank > 0 || (rank === 0 && next.evidence > now.evidence)
  return { ...(more ? next : now), votes }
}

function keep(
  file: string,
  subtitle: string,
  next: Omit<KeptTime, 'votes'>,
  teller: Teller,
) {
  const key = subtitleKey(subtitle)
  if (key === null) return
  const vote = voteOf(teller, `${file} ${key}`)
  if (vote === null) return
  store().change(file, (now) => ({
    ...now,
    times: {
      ...now.times,
      [key]: better(now.times[key], { ...next, votes: 0 }, vote),
    },
  }))
}

const asLines = (starts: number[]) => starts.map((start) => ({ start }))
const same = (one: number[] | null, other: number[] | null) =>
  JSON.stringify(one) === JSON.stringify(other)

/** Whether two tracks have the time of one film. */
async function together(one: number[], other: number[]) {
  if (same(one, other)) return true
  const fit = await fitTimes(asLines(one), asLines(other))
  return fit.answer === 'right' && fit.drift === 0
}

/** How much of the film a track said to be whole has to reach. */
const WHOLE = 0.7

/** Keeps the time of `subtitle` (the id of the lines as they were found) by
 * when the file's own lines start, fitted here. With the `whole` track, its
 * times are kept too, and any other subtitle is fitted to them later. */
export async function keepByLines(
  {
    file,
    subtitle,
    starts,
    whole,
  }: { file: string; subtitle: string; starts: number[]; whole: boolean },
  teller: Teller,
) {
  const lines = keptSubtitle(subtitle)
  const key = subtitleKey(subtitle)
  if (lines === null || key === null || starts.length > MOST_STARTS) return
  const own = spans(lines)
  const time = await timeBy(starts, own)
  if (!time) return
  const last = own.reduce((most, l) => Math.max(most, l.start), 0)
  const end = last * time.ratio + time.pieces.at(-1)!.offset
  if (!whole || starts.at(-1)! < end * WHOLE)
    return keep(file, subtitle, { ...time, by: 'lines' }, teller)

  const before = store().read(file).starts
  const agree = before === null || (await together(before, starts))
  // What the others confirmed are the lines kept, and not these, which only
  // agree with them.
  const kept =
    agree && before && !same(before, starts) ? await timeBy(before, own) : time
  const vote = voteOf(teller, `${file} starts`)
  if (vote === null) return
  store().change(file, (now) => {
    // Another player said something meanwhile: this one is let go.
    if (!same(now.starts, before)) return now
    const next = ownLines(now, starts, agree, vote)
    if (!kept || (!agree && next.starts !== starts)) return next
    return { ...next, times: withOwn(next, key, kept) }
  })
}

type Time = Omit<KeptTime, 'by' | 'votes'>

/** Where the lines go by these starts; none unless it holds all the film. */
async function timeBy(
  starts: number[],
  own: Span[],
): Promise<Time | undefined> {
  const fit = await fitTimes(asLines(starts), own)
  if (!holds(fit, own)) return undefined
  const { evidence, covers } = fit
  return { ...placementOf(fit), evidence, covers }
}

/** The times with the one the file's own lines gave a subtitle. While those are
 * the word of one Casa, one the server confirmed stays. */
function withOwn({ times, votes }: FileTimes, key: string, time: Time) {
  const old = times[key]
  const stays =
    old &&
    (old.by === 'own'
      ? old.evidence >= time.evidence
      : old.votes >= SERVER && votes < ENOUGH)
  return stays
    ? times
    : { ...times, [key]: { ...time, by: 'own' as const, votes: 0 } }
}

/** The file's times once a player said when its lines start. */
function ownLines(
  now: FileTimes,
  starts: number[],
  agree: boolean,
  vote: number,
): FileTimes {
  if (now.starts === null) return { ...now, starts, votes: vote }
  if (agree) return { ...now, votes: Math.min(SERVER, now.votes + vote) }
  if (!vote || (now.votes >= SERVER && vote < SERVER)) return now
  if (now.votes > vote) return { ...now, votes: now.votes - vote }
  const others = Object.entries(now.times).filter(([, t]) => t.by !== 'own')
  return { starts, votes: vote, times: Object.fromEntries(others) }
}

/** Keeps the time a subtitle matched to the file gave: no player said it. */
export function keepByMatch(file: string, subtitle: string, fit: Fit) {
  const lines = keptSubtitle(subtitle)
  if (lines === null || !holds(fit, spans(lines))) return
  const { evidence, covers } = fit
  keep(
    file,
    subtitle,
    { ...placementOf(fit), evidence, covers, by: 'match' },
    'server',
  )
}

/** The furthest the speech moves a subtitle (`align.ts`), in ms. */
const SPEECH_REACH = 120_000

/** Keeps a time the speech confirmed for the whole film. */
export function keepBySpeech(
  file: string,
  subtitle: string,
  { ratio, pieces }: Placement,
  teller: Teller,
) {
  const lines = keptSubtitle(subtitle)
  const own = lines === null ? [] : spans(lines)
  if (!own.length || !(ratio >= 0.95 && ratio <= 1.05)) return
  if (!pieces.every((p) => Math.abs(p.offset) <= SPEECH_REACH)) return
  const starts = own.map((l) => l.start)
  const covers: KeptTime['covers'] = [Math.min(...starts), Math.max(...starts)]
  keep(
    file,
    subtitle,
    { ratio, pieces, covers, evidence: 0, by: 'speech' },
    teller,
  )
}

/** The time kept of a subtitle in the file. `sure`: nobody has to check it. */
export function keptTime(file: string, subtitle: string) {
  const key = subtitleKey(subtitle)
  const { times, votes } = store().read(file)
  const time = key === null ? undefined : times[key]
  if (!time) return null
  const { by, ratio, pieces } = time
  return {
    placement: { ratio, pieces },
    /** By the file's own lines, which go before a subtitle matched to it. */
    byFile: RANKS[by] >= RANKS.lines,
    // A part of the lines may be before a cut nobody has seen.
    sure: by !== 'lines' && (by === 'own' ? votes : time.votes) >= ENOUGH,
  }
}

/** When the file's own lines start, and an id that changes with them. `sure`:
 * enough said so; until then they are a guess, however well one fits them. */
export function keptStarts(file: string) {
  const { starts, votes } = store().read(file)
  if (starts === null) return null
  const id = createHash('sha256').update(JSON.stringify(starts)).digest('hex')
  return { starts, id: id.slice(0, 16), sure: votes >= ENOUGH }
}
