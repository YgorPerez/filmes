// The time of a subtitle by the file's own ones (#5460). A device reads in the
// index of the file it plays, or in the film as it goes, when each line of a
// track of the file starts, and sends only these times. The server has the
// lines of the subtitle that plays, and fit.ts lays them on the reference.
import { spans } from './align'
import { fitTimes, type Fit, type Piece } from './fit'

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
}

type Sure = Exclude<Fit, { answer: 'unsure' }>
type Sureness = Pick<Sure, 'evidence' | 'share' | 'covers' | 'drift'>

/** `alignment` is as in the answer to `speech`: null moves nothing. `pieces`
 * comes only when there are two or more; `offset` is then the first one's.
 * How a client applies them is in `placed` (fit.ts). */
export type ReferenceAnswer =
  | (Sureness & {
      answer: 'fitted' | 'right'
      alignment: { ratio: number; offset: number; pieces?: Piece[] }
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

function asked(value: unknown): Asked | null {
  const { subtitle, reference } = (value ?? {}) as Record<string, unknown>
  if (typeof subtitle !== 'string' || !/^[0-9a-f]{32}$/.test(subtitle))
    return null
  const { starts, whole } = (reference ?? {}) as Record<string, unknown>
  return isStarts(starts) && typeof whole === 'boolean'
    ? { subtitle, reference: { starts, whole } }
    : null
}

/** Whether an `alignment` is asked by the file's own times. */
export const isByReference = (value: unknown) =>
  typeof value === 'object' && value !== null && 'reference' in value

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
  const reference = ask.reference.starts.map((start) => ({ start }))
  const fit = await fitTimes(reference, spans(lines))
  if (fit.answer === 'unsure') return { ...fit, alignment: null }
  const { evidence, share, covers, drift } = fit
  const sureness = { evidence, share, covers, drift }
  if (fit.answer === 'right')
    return { answer: 'right', alignment: { ratio: 1, offset: 0 }, ...sureness }
  const { ratio, pieces } = fit
  const { offset } = pieces[0]!
  return {
    answer: 'fitted',
    alignment:
      pieces.length > 1 ? { ratio, offset, pieces } : { ratio, offset },
    ...sureness,
  }
}
