// Another subtitle of the same language, for one that nothing could put in time
// in two minutes of film (#5462). The player says which others its list has and
// what it knows of the file: when the lines of its own subtitles start, or the
// speech it heard. Each is laid on the same reference, and the one it explains
// best wins:
//
// - by the file's own lines: the part of the subtitle's lines that have one of
//   the reference, times the part of the reference's that get one. `evidence`
//   grows with the number of lines, so it cannot compare two subtitles, and
//   the first part alone takes one of half the film;
// - by the speech: its correlation, only of a time that holds all over the film;
// - by those made for the same kind of release that agree (#5461), with nothing
//   better: a guess, which the player goes on checking.
//
// It has to be as sure as the time of any subtitle is, so another film's stays
// out, and one that has a time of its own by the same reference is not changed.
import type { SubtitleFit } from '@filmes/finder/subtitle-fit'
import { spans, type Span } from './align'
import { keepConfirmed } from './confirmed-times'
import { keepRead, referenceTimes } from './file-reference'
import { fitTimes, type Placement, placed } from './fit'
import { fileKey, readsFree, subtitleFile, type SubtitleQuery } from './index'
import { holds, keptStarts, placementOf } from './kept-times'
import { fitBySpeech, type Heard } from './live-fit'
import { heardSpeech } from './local'
import { openedReferences } from './opened-files'
import { addressInTime, agreedLines, foundUnder, keptServed } from './sync'

/** The most subtitles read for a question. All are of a source with no quota,
 * or here already, and each is kept, so asking again downloads nothing. */
const MOST_READ = 6
const MOST_OTHERS = 20
const MOST_REFERENCES = 3

type Question = {
  /** The id of the one the player shows, as it got it. */
  subtitle: string
  /** The others of its language, best first, by the id the list has. */
  others: string[]
  references: { starts: number[]; whole: boolean }[]
  /** The name of a file the server opened for a page (opened-files.ts). */
  fileLines?: string
  heard: Heard[] | null
}

export type AnotherAnswer = {
  answer:
    | 'another'
    /** The one that plays has a time by what is known: there is no hurry. */
    | 'stands'
    /** None is better. With `again`, some could not be read now. */
    | 'none'
  /** The other one, by its id in the list, and where it is in time. */
  subtitle?: string
  url?: string
  /** The same time, for a player that moves the lines itself (the site). */
  alignment?: SubtitleFit
  /** Nobody has to check its time. */
  sure?: boolean
  again?: true
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)

/** Whether an `alignment` asks for another subtitle. */
export const isForAnother = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && 'others' in value

/** The times of the file's own lines as a player sends them; none when it sends
 * none, and null when they are not times. */
function sentReferences(value: unknown): Question['references'] | null {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MOST_REFERENCES) return null
  const times = value.map(referenceTimes)
  return times.every((t) => t !== null) ? times : null
}

function asked(value: object): Question | null {
  const { subtitle, others, references, fileLines, ...told } = value as Record<
    string,
    unknown
  >
  if (!isId(subtitle) || (fileLines !== undefined && !isId(fileLines)))
    return null
  const sent = sentReferences(references)
  if (!sent || !Array.isArray(others) || !others.every(isId)) return null
  return {
    subtitle,
    others: [...new Set(others)].slice(0, MOST_OTHERS),
    references: sent,
    fileLines,
    heard: told.speech === undefined ? null : heardSpeech(told),
  }
}

type Candidate = { id: string; found: string; lines: Span[] }
type Chosen = { id: string; found: string; time: Placement; sure: boolean }
/** What one reference says: the present one has a time by it, another one has
 * the best, or neither. */
type Said = 'stands' | Chosen | undefined

/** How near a line has to be to be that of the reference, in ms. */
const NEAR = 400

/** The part of `starts` with one of `shown` near. */
function reached(starts: number[], shown: number[]) {
  let at = 0
  const near = starts.filter((start) => {
    while (
      at < shown.length - 1 &&
      Math.abs(shown[at + 1]! - start) <= Math.abs(shown[at]! - start)
    )
      at++
    return Math.abs(shown[at]! - start) <= NEAR
  })
  return near.length / starts.length
}

type Scored = Chosen & { score: number }

const higher = (best: Scored | undefined, one: Scored) =>
  best && best.score >= one.score ? best : one

/** The better by the lines of the file: the best so far, or this one. */
async function betterByLines(
  best: Scored | undefined,
  { starts, whole }: Question['references'][number],
  { id, found, lines }: Candidate,
): Promise<Scored | undefined> {
  const fit = await fitTimes(
    starts.map((start) => ({ start })),
    lines,
  )
  if (fit.answer === 'unsure') return best
  const time = placementOf(fit)
  const shown = lines
    .map((l) => placed(time, l.start))
    .filter((at) => at !== null)
    .sort((a, b) => a - b)
  const score = fit.share * reached(starts, shown)
  const sure = whole && holds(fit, lines)
  return higher(best, { id, found, time, sure, score })
}

async function byLines(
  reference: Question['references'][number],
  present: Span[],
  others: Candidate[],
): Promise<Said> {
  const starts = reference.starts.map((start) => ({ start }))
  if ((await fitTimes(starts, present)).answer !== 'unsure') return 'stands'
  let best: Scored | undefined
  // One after the other: each one works the processor of the server.
  for (const other of others) best = await betterByLines(best, reference, other)
  return best
}

/** Each fit holds the server for some 50 ms. */
const breath = () => new Promise((resolve) => setImmediate(resolve))

async function bySpeech(
  heard: Heard[],
  present: Span[],
  others: Candidate[],
): Promise<Said> {
  if (fitBySpeech(heard, present)) return 'stands'
  let best: Scored | undefined
  for (const { id, found, lines } of others) {
    await breath()
    const said = fitBySpeech(heard, lines)
    if (!said?.whole) continue
    const { ratio, offset } = said.fit
    const time = { ratio, pieces: [{ from: 0, offset }] }
    best = higher(best, { id, found, time, sure: true, score: said.score })
  }
  return best
}

/** Only a guess, so it never says that the present one stands. */
async function byAgreement(
  query: SubtitleQuery,
  present: Span[],
  others: Candidate[],
): Promise<Said> {
  const lines = query.release ? await agreedLines(query) : null
  if (!lines) return undefined
  const starts = lines.map((l) => l.start).sort((a, b) => a - b)
  const said = await byLines({ starts, whole: false }, present, others)
  return said === 'stands' ? undefined : said
}

/** The files of the first of `ids` that cost no quota. */
async function readAll(ids: string[]) {
  const wanted = ids
    .map((id) => ({ id, found: foundUnder(id) }))
    .filter(({ found }) => readsFree(found))
    .slice(0, MOST_READ)
  const files = await Promise.all(
    wanted.map(async (one) => ({ ...one, vtt: await subtitleFile(one.found) })),
  )
  const read = files.flatMap(({ id, found, vtt }) =>
    vtt === null ? [] : [{ id, found, lines: spans(vtt) }],
  )
  return { read, missing: files.length - read.length }
}

const fitOf = ({ ratio, pieces }: Placement): SubtitleFit => ({
  ratio,
  offset: pieces[0]!.offset,
  ...(pieces.length > 1 && { pieces }),
})

const isStay = ({ ratio, pieces }: Placement) =>
  ratio === 1 && pieces.every((p) => p.offset === 0)

/** The answer to a player whose subtitle has no sure time after two minutes;
 * null when it is not asked right. What makes the time of the other one sure
 * is kept for the file, as for any (#5463). */
export async function anotherSubtitle(
  query: SubtitleQuery,
  value: object,
  household: string,
  autosync: boolean,
): Promise<AnotherAnswer | null> {
  const question = asked(value)
  if (!question) return null
  if (!autosync) return { answer: 'stands' }
  const began = Date.now()
  const vtt = keptServed(question.subtitle)
  // Another source stood in for it (#2653): its lines are not known.
  const present = vtt === null ? [] : spans(vtt)
  const { read, missing } = await readAll(
    question.others.filter((id) => id !== question.subtitle),
  )
  const { answer, by } = await said(question, query, household, present, read)
  console.info(
    `another subtitle: ${answer === undefined ? 'none' : answer === 'stands' ? answer : 'found'}` +
      `, by ${by}, of ${read.length}, ${missing} unread, took ${Date.now() - began} ms`,
  )
  if (answer === 'stands') return { answer }
  if (!answer) return { answer: 'none', ...(missing > 0 && { again: true }) }
  const { id, found, time, sure } = answer
  return {
    answer: 'another',
    subtitle: id,
    url: isStay(time)
      ? `/api/legendas/${found}.vtt`
      : addressInTime(found, time),
    alignment: fitOf(time),
    sure,
  }
}

/** When the file's own lines start, and who says so: the player that asks, this
 * server, which read the file, or what is kept of the file. */
type FileLines = Question['references'][number] & {
  by: 'player' | 'server' | 'kept'
}

async function fileLinesKnown(
  { references, fileLines }: Question,
  query: SubtitleQuery,
  household: string,
): Promise<FileLines[]> {
  const read = await openedReferences(household, fileLines)
  const own = [
    ...references.map((r) => ({ ...r, by: 'player' as const })),
    ...(read?.references ?? []).map(({ starts, whole }) => ({
      starts,
      whole,
      by: 'server' as const,
    })),
  ]
  const file = fileKey(query)
  if (own.length || file === null) return own
  const kept = keptStarts(file)
  // Until enough said so, what fits them is no surer than they are.
  return kept ? [{ starts: kept.starts, whole: kept.sure, by: 'kept' }] : []
}

/** Keeps the sure time of the other one for the file, as the word of who gave
 * the lines. The ones kept already say nothing new: whoever sent them would be
 * confirmed by any other player that asks. */
async function keepByFile(
  { by, starts, whole }: FileLines,
  found: string,
  { fileLines }: Question,
  query: SubtitleQuery,
  household: string,
) {
  if (by === 'server') void keepRead(household, fileLines!, found, starts)
  if (by === 'player')
    await keepConfirmed(
      query,
      { subtitle: found, reference: { starts, whole } },
      { answer: 'fitted', alignment: null },
      { household },
    )
}

async function saidBySpeech(
  heard: Heard[],
  query: SubtitleQuery,
  household: string,
  present: Span[],
  others: Candidate[],
): Promise<Said> {
  const spoken = await bySpeech(heard, present, others)
  if (!spoken || spoken === 'stands') return spoken
  const { ratio, pieces } = spoken.time
  await keepConfirmed(
    query,
    { subtitle: spoken.found },
    { alignment: { ratio, offset: pieces[0]!.offset }, confirmed: true },
    { household },
  )
  return spoken
}

/** What the references say, the strongest first (#5457). */
async function said(
  question: Question,
  query: SubtitleQuery,
  household: string,
  present: Span[],
  others: Candidate[],
): Promise<{ answer: Said; by: string }> {
  for (const lines of await fileLinesKnown(question, query, household)) {
    const answer = await byLines(lines, present, others)
    if (!answer) continue
    if (answer !== 'stands' && answer.sure)
      await keepByFile(lines, answer.found, question, query, household)
    return { answer, by: "the file's lines" }
  }
  const { heard } = question
  const spoken =
    heard && (await saidBySpeech(heard, query, household, present, others))
  if (spoken) return { answer: spoken, by: 'speech' }
  return {
    answer: await byAgreement(query, present, others),
    by: 'the same release',
  }
}
