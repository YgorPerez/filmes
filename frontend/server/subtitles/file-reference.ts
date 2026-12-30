// The time of a subtitle by the file's own ones (#5460). A device reads in the
// index of the file it plays, or in the film as it goes, when each line of a
// track of the file starts, and sends only these times. The server has the
// lines of the subtitle that plays, and fit.ts lays them on the reference.
import { fitOf, spans, startsAsLines } from './align'
import type { Fit } from './fit'
import { fileKey, keptSubtitle } from './index'
import { holds, keepByLines, placementOf } from './kept-times'
import type { FileReferences } from '@filmes/finder/file-lines'
import type { SubtitleFit } from '@filmes/finder/subtitle-fit'
import {
  openedEnds,
  openedReferences,
  openedTeller,
  READ_MS,
} from './opened-files'
import { addressInTime, foundUnder, keptServed } from './sync'

/** Asked beside `speech` (local.ts), in the same `alignment` of a player's
 * `legendas`. A server from before #5460 refuses it (400). */
type Asked = {
  /** The id of the subtitle the player shows, as it got it. */
  subtitle: string
  reference: {
    /** When the lines of one track start, in ms of the file, in order. */
    starts: number[]
    /** The track of the whole film, and not only what was read of it. */
    whole: boolean
  }
  /** Sincronizar de novo (#2048): the lines around this moment say it, in ms. */
  from?: number
}

type Sure = Exclude<Fit, { answer: 'unsure' }>
type Sureness = Pick<Sure, 'evidence' | 'share' | 'covers' | 'drift'> & {
  /** It holds for all the lines, also where nothing was compared. */
  lasts: boolean
}

/** `alignment` is as in the answer to `speech`: null moves nothing. `pieces`
 * comes only when there are two or more; `offset` is then the first one's.
 * How a client applies them is in `placed` (fit.ts). */
export type ReferenceAnswer =
  | (Sureness & {
      answer: 'fitted' | 'right'
      alignment: SubtitleFit
    })
  | {
      answer: 'unsure'
      alignment: null
      why: 'off' | 'no lines' | Extract<Fit, { answer: 'unsure' }>['why']
      evidence?: number
      share?: number
    }

const LONGEST = 8 * 3_600_000
const MOST_STARTS = 20_000

function isStarts(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= MOST_STARTS &&
    value.every(
      (at: unknown, i) =>
        typeof at === 'number' &&
        Number.isInteger(at) &&
        at >= (i ? (value[i - 1] as number) : 0) &&
        at <= LONGEST,
    )
  )
}

const isMoment = (value: unknown): value is number | undefined =>
  value === undefined ||
  (Number.isInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= LONGEST)

/** The subtitle that is asked about, and from when; null when it is neither. */
function askedOf(value: unknown) {
  const { subtitle, from } = (value ?? {}) as Record<string, unknown>
  if (typeof subtitle !== 'string' || !/^[0-9a-f]{32}$/.test(subtitle))
    return null
  return isMoment(from) ? { subtitle, from } : null
}

function asked(value: unknown): Asked | null {
  const about = askedOf(value)
  const times = referenceTimes((value as Partial<Asked> | null)?.reference)
  return about && times && { ...about, reference: times }
}

/** The times of one track of the file as a player sends them, or null. */
export function referenceTimes(value: unknown): Asked['reference'] | null {
  const { starts, whole } = (value ?? {}) as Record<string, unknown>
  return isStarts(starts) && typeof whole === 'boolean'
    ? { starts, whole }
    : null
}

/** Whether an `alignment` is asked by the file's own times. */
export const isByReference = (value: unknown) =>
  typeof value === 'object' && value !== null && 'reference' in value

function alignmentOf(fit: Sure): SubtitleFit {
  if (fit.answer === 'right') return { ratio: 1, offset: 0 }
  const { ratio, pieces } = fit
  const { offset } = pieces[0]!
  return pieces.length > 1 ? { ratio, offset, pieces } : { ratio, offset }
}

/** Where the lines of the subtitle go by the file's own times; null when it is
 * not asked right. `kept` gives the lines the player got under an id. */
export async function referenceAlignment(
  value: unknown,
  autosync: boolean,
  kept: (id: string) => string | null,
): Promise<ReferenceAnswer | null> {
  const ask = asked(value)
  if (!ask) return null
  const unsure = { answer: 'unsure', alignment: null } as const
  if (!autosync) return { ...unsure, why: 'off' }
  const lines = kept(ask.subtitle)
  if (lines === null) return { ...unsure, why: 'no lines' }
  const reference = startsAsLines(ask.reference.starts)
  const fit = await fitOf(reference, spans(lines), ask.from)
  if (fit.answer === 'unsure') return { ...fit, alignment: null }
  const { evidence, share, covers, drift } = fit
  const lasts = holds(fit, spans(lines))
  const sureness = { evidence, share, covers, drift, lasts }
  return { answer: fit.answer, alignment: alignmentOf(fit), ...sureness }
}

/** Asked by a page that cannot read the file (#5449): the server reads its
 * index, by the name it gave the link (opened-files.ts). */
export const isByOpenedFile = (value: unknown) =>
  typeof value === 'object' && value !== null && 'fileLines' in value

/** `url`: the same subtitle in the time of the file. `alignment`: how the lines
 * the page shows get there, for one that moves them itself (#5487). */
type OpenedAnswer =
  | { answer: 'fitted'; url: string; alignment: SubtitleFit }
  | { answer: 'right' }
  | {
      answer: 'unsure'
      /** `unread`: the file did not answer now, and may later. */
      why: 'off' | 'no lines' | 'no file' | 'unread' | 'no fit' | Missing
    }
type Missing = NonNullable<FileReferences['why']>

const seconds = (ms: number) => Math.round(ms / 100) / 10

function logged(kind: string, count: number, fit: Sure, began: number) {
  const { evidence, share, covers, drift } = fit
  const { ratio, pieces } =
    fit.answer === 'fitted' ? fit : { ratio: 1, pieces: [] }
  console.info(
    `subtitle by the file: ${fit.answer}, index, ${kind}, ${count} lines, ` +
      `ratio ${ratio.toFixed(4)}, shift ${pieces.map((p) => seconds(p.offset)).join('/') || 0} s, ` +
      `evidence ${Math.round(evidence)}, share ${share.toFixed(2)}, ` +
      `covers ${covers.map(seconds).join('-')} s, drift ${Math.round(drift)}, ` +
      `took ${Date.now() - began} ms`,
  )
}

/** Keeps for the file the time that its own lines gave (#5463): the next one to
 * open it has it from the first line. The file is the one these lines were read
 * of, by the hash the server read too, whatever the page says it plays. No
 * answer waits for it. */
export async function keepRead(
  household: string,
  fileLines: string,
  subtitle: string,
  starts: number[],
) {
  try {
    const ends = await openedEnds(household, fileLines, READ_MS)
    const file = ends && fileKey(ends)
    if (file)
      await keepByLines(
        { file, subtitle, starts, whole: true },
        openedTeller(household, fileLines),
      )
  } catch (error) {
    console.error('subtitles: a time read from the file was not kept', error)
  }
}

/** Where the lines found as `found` go by `starts`, when the player shows them
 * as `shown`; undefined when that is not sure. */
async function readFit(
  starts: number[],
  shown: { id: string; vtt: string },
  found: string,
  from?: number,
) {
  const reference = startsAsLines(starts)
  const fit = await fitOf(reference, spans(shown.vtt), from)
  if (fit.answer === 'unsure') return undefined
  const alignment = alignmentOf(fit)
  if (fit.answer === 'right' || shown.id === found) return { fit, alignment }
  // What it has was moved by another reference: the time is of the found ones.
  const own = keptSubtitle(found)
  const whole = own === null ? null : await fitOf(reference, spans(own), from)
  if (!whole || whole.answer === 'unsure') return undefined
  // It was right as it came.
  return {
    fit: { ...whole, ...placementOf(whole), answer: 'fitted' as const },
    alignment,
  }
}

/** The subtitle in the time of the file a page plays, moved here: the page
 * only loads it. Null when it is not asked right. */
export async function openedAlignment(
  value: unknown,
  household: string,
  autosync: boolean,
): Promise<OpenedAnswer | null> {
  const about = askedOf(value)
  const { fileLines } = (value ?? {}) as Record<string, unknown>
  if (!about || typeof fileLines !== 'string') return null
  const { subtitle, from } = about
  const began = Date.now()
  const unsure = (why: Extract<OpenedAnswer, { why: string }>['why']) => {
    if (why !== 'off') console.info(`subtitle by the file: unsure, ${why}`)
    return { answer: 'unsure', why } as const
  }
  if (!autosync) return unsure('off')
  const vtt = keptServed(subtitle)
  if (vtt === null) return unsure('no lines')
  const read = await openedReferences(household, fileLines)
  if (read === undefined) return unsure('no file')
  if (read === null) return unsure('unread')
  if (!read.references.length) return unsure(read.why ?? 'no index')
  const found = foundUnder(subtitle)
  for (const { starts, kind } of read.references) {
    const read = await readFit(starts, { id: subtitle, vtt }, found, from)
    if (!read) continue
    const { fit, alignment } = read
    logged(kind, starts.length, fit, began)
    if (from === undefined) void keepRead(household, fileLines, found, starts)
    return fit.answer === 'right'
      ? { answer: 'right' }
      : {
          answer: 'fitted',
          url: addressInTime(found, placementOf(fit)),
          alignment,
        }
  }
  return unsure('no fit')
}
