import type { ConvertedFile } from '@filmes/finder/converted-file'
import { errorCode } from '@filmes/finder/failure-report'
import type { Asking } from './site'
import { fileSources, type Found, type NoSource, type Sources } from './sources'
import { troubles } from './trouble'

// The debrid's converted version of what this TV did not open (#4026), after
// the files it might open as they are. What joins the converter's pieces is
// `converted-film.ts`, loaded only when a file gets here.

type Body = {
  /** What to hear, and what else will do. */
  audio: string
  fallback: string
  capabilities: { nativeContainers?: string[] }
} & Record<string, unknown>
export type Listing = (ask: Asking, body: Body) => Sources

/** Files in a row the converter gives nothing of before it is left alone: it
 * refuses some, and in an outage every one. */
const MOST = 3

type ToFilm = typeof import('./converted-film').convertedFilm
/** Whether the file plays here as it is, before it is tried: `ask` goes to the
 * converted version where there is one, and opens as it is if nothing
 * converted does. */
export type Judge = (
  found: Found,
  detail: Found['detail'],
) => 'plays' | 'ask' | 'convert'

/** Asks for the converted version of a file, `MOST` times at most. */
function converter(
  ask: Asking,
  { fallback, ...body }: Body,
  film: () => Promise<ToFilm>,
) {
  const trouble = troubles(ask)
  let asked = 0
  return {
    asked: () => asked,
    isOut: () => asked >= MOST,
    async of(file: Found): Promise<Found | undefined> {
      asked += 1
      const { download, debridRef, resolution, original } = file.converts
      const answer = await ask('conversao', { ...body, download, debridRef })
      if (answer?.status !== 200) {
        trouble(
          'conversion',
          answer ? { status: answer.status } : { reason: 'no_answer' },
        )
        return undefined
      }
      const wanted = body.audio === 'original' ? original : [body.audio]
      try {
        const play = (await film())(answer.body as ConvertedFile, {
          languages: [...wanted, fallback],
          resolution,
          trouble,
        })
        return play && { ...file, film: play }
      } catch (error) {
        // The part did not load: the file does not open, as any other.
        trouble('converted_part', { reason: errorCode((error as Error).name) })
        return undefined
      }
    },
  }
}

/** Why nothing is left, once the files say that they are over. */
function whyNone({ error, tried }: NoSource, asked: number, never: boolean) {
  if (error !== 'no_source' || tried === 0) return { error, tried }
  if (asked > 0) return { error: 'conversion', tried }
  return { error: never ? 'no_conversion' : error, tried }
}

/** `film`: what plays a converted file here; a test brings its own. `judge`:
 * for a device whose limits are known (#4029); a browser tries each file. */
export function titleSources(
  ask: Asking,
  asked: Body,
  film: () => Promise<ToFilm> = async () =>
    (await import('./converted-film')).convertedFilm,
  judge: Judge = () => 'plays',
): Sources {
  const { fallback: _, ...body } = asked
  const files = fileSources(ask, body)
  const opensMkv = body.capabilities.nativeContainers?.includes('mkv')
  const converted = converter(ask, asked, film)
  /** The best first, as they came. */
  const kept: Found[] = []
  /** Those that `ask`, none of them opened as it is. */
  const unsaid: Found[] = []
  let converting = false
  let never = false
  let end: NoSource | undefined

  /** The converted version of the best ones, once their turn came. */
  async function fromKept() {
    while (converting && kept.length > 0 && !converted.isOut()) {
      const found = await converted.of(kept.shift()!)
      if (found) return found
    }
    return undefined
  }
  /** Whether the list or the converter has no more to give. */
  function over(): NoSource | undefined {
    if (end) return whyNone(end, converted.asked(), never)
    return converting && converted.isOut()
      ? { error: 'conversion', tried: converted.asked() }
      : undefined
  }
  /** A file that plays as it is, unless this browser does not open its kind:
   * the server puts those after all the rest. */
  function asItIs(file: Found) {
    const { download, packed } = file.converts
    if (download) kept.push(file)
    const isOut = packed && !opensMkv
    converting ||= isOut
    return isOut ? undefined : file
  }
  /** What of a file just listed to open now; none when it waits or is out. */
  async function chosen(file: Found): Promise<Found | undefined> {
    const { download } = file.converts
    const said = judge(file, file.detail)
    if (said === 'plays') return asItIs(file)
    if (!download) return said === 'ask' ? file : undefined
    if (said === 'ask') unsaid.push(file)
    return converted.isOut() ? undefined : converted.of(file)
  }
  /** The next file of the list, when it is one to open now. */
  async function listed() {
    const file = await files.next()
    if ('error' in file) {
      end = file
      converting = true
      return undefined
    }
    never ||= file.converts.never
    return chosen(file)
  }

  return {
    async next() {
      for (;;) {
        const found = await fromKept()
        if (found) return found
        const ended = over()
        if (ended) return unsaid.shift() ?? ended
        const opens = await listed()
        if (opens) return opens
      }
    },
  }
}
