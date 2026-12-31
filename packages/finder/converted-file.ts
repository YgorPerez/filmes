// Real-Debrid's converted version of a file (#2879): what the server says of
// it. Its plain links send no CORS header, so a page cannot read their audio
// tracks; the converted ones do, as H.264 and AAC.

export type ConvertedFile = {
  /** Real-Debrid's name for the download. */
  download: string
  /** The address of a piece, with `{audio}`, `{subtitles}`, `{audioCodec}`,
   * `{quality}` and `{format}` to fill in. */
  url: string
  /** The film's length, in seconds. */
  duration: number
  /** The file's own video codec. */
  video?: string
  /** The file's audio tracks, in its order. */
  audio: {
    /** Its name in the address (`ger1`). */
    track: string
    language: string
    codec?: string
    channels?: number
  }[]
  /** The converter's quality; the file's own when absent. */
  quality?: string
}

/** How a source reaches its converted version. */
export type Conversion = {
  failures?: ConversionFailures
  trouble?: (
    reason: 'probe' | 'retry' | 'cut' | 'speech',
    answer: ConversionFailure,
  ) => void
  /** Real-Debrid's name for the download. */
  download: string
  /** Asks the server for it, once; undefined when there is none. */
  about: () => Promise<ConvertedFile | undefined>
  /** The same to start a play from it: undefined too while it rests. */
  ask: () => Promise<ConvertedFile | undefined>
  /** The addons name one language: the browser's first track is likely the
   * one she wants, so the play need not wait for the answer. */
  oneLanguage: boolean
  /** The server knows that it is down or failed this file: the Finder's own
   * path goes first, and this one is what is left (#5111). */
  last?: boolean
  /** Its source is dropped: a question still on its way ends unheard. */
  leave: () => void
}

/** How long the page leaves a file that the converter refused (HEVC, at
 * times), after 20 s. An outage is the server's to know (#4917). */
const REST_MS = 5 * 60_000
const refused = new Map<string, number>()

export function converterFailed({ download }: ConvertedFile) {
  refused.set(download, Date.now() + REST_MS)
}

export const converterWorked = () => refused.clear()

/** Whether to leave the converter alone for this download. */
export function converterRests(download: string) {
  for (const [file, until] of refused)
    if (until <= Date.now()) refused.delete(file)
  return refused.has(download)
}

/** The waits before the converter is asked again for what it did not give, the
 * last one repeated: most of its failures pass in seconds, and an outage lasts
 * hours. */
const AGAIN_MS = [10_000, 20_000, 60_000, 120_000, 300_000]

export type ConversionProbe = () => Promise<boolean | 'refused'>

/** Asks the converter again now and then (`gives`), while the page is seen,
 * until it gives film; false once `wanted` says that nobody waits for it. */
export async function converterBack(
  gives: ConversionProbe,
  wanted: () => boolean,
) {
  for (let tries = 0; ; tries++) {
    const wait = AGAIN_MS[Math.min(tries, AGAIN_MS.length - 1)]
    await new Promise((resolve) => setTimeout(resolve, wait))
    if (!wanted()) return false
    if (document.hidden) continue
    const result = await gives()
    if (result === 'refused') return false
    if (result) return wanted()
  }
}

/** Above 1080p the converter would not keep up with the film. */
export const convertedQuality = (resolution = 0) =>
  resolution > 1080 ? '1080p_8mbps' : undefined

/** The piece that starts at the whole second `at`, with one audio track. */
export function pieceAddress(
  { url, quality = 'full' }: ConvertedFile,
  audio: string,
  at: number,
) {
  const filled = url
    .replace('{audio}', audio)
    .replace('{subtitles}', 'none')
    .replace('{audioCodec}', 'aac')
    .replace('{quality}', quality)
    .replace('{format}', 'mp4')
  return `${filled}?t=${at}`
}

/** Only the stage still missing and a fixed reason leave the player. */
export type ConversionFailure = {
  stage: 'first_byte' | 'fragment' | 'playback'
  answer: 'refused' | 'empty' | 'silent' | 'unreachable' | 'decode'
  status?: number
}

/** A service failure can recover on a later probe. An explicit HTTP
 * answer still ends this piece without spending retries on it. */
export function conversionResponse(status: number): ConversionFailure {
  const transient = status >= 500 || status === 408 || status === 429
  return {
    stage: 'first_byte',
    status,
    answer: transient ? 'unreachable' : 'refused',
  }
}

export function conversionExhausted(
  failure: ConversionFailure,
  empty: number,
  {
    limit,
    delay,
    deadline,
  }: { limit: number; delay: number; deadline: number },
) {
  return (
    failure.status !== undefined ||
    failure.answer === 'refused' ||
    empty >= limit ||
    Date.now() + delay >= deadline
  )
}

/** Whether the answer says something of the service: not a file it refuses, a
 * limit of the account, nor film that this device does not decode. */
const isOfService = ({ answer, stage, status }: ConversionFailure) =>
  answer !== 'refused' &&
  answer !== 'decode' &&
  stage !== 'playback' &&
  (status === undefined || status >= 500)

/** One play's converter route only. Remember an exhausted piece across
 * reader changes, never its signed address or a cancellation. */
export class ConversionFailures {
  private readonly denied = new Map<string, number>()

  restricted(download: string) {
    return this.denied.get(download)
  }

  private readonly unavailable = new Map<string, number>()
  /** A second lookup may recover a transient metadata failure (#2936). */
  mayAsk(download: string) {
    return (
      !this.restricted(download) && (this.unavailable.get(download) ?? 0) < 2
    )
  }

  missing(download: string, status?: number) {
    if (status === 451 || status === 401 || status === 403)
      this.denied.set(download, status)
    const previous = this.unavailable.get(download) ?? 0
    this.unavailable.set(
      download,
      status && status >= 400 && status < 500 ? 2 : previous + 1,
    )
  }

  private readonly tells = new Map<string, (gave: boolean) => void>()
  private readonly told = new Map<string, boolean>()

  /** `tell` hears how the converter does with the download, for the server
   * (#4917): once, and again when that changes. */
  heard(download: string, tell: (gave: boolean) => void) {
    this.tells.set(download, tell)
  }

  private say(download: string, gave: boolean) {
    if (this.told.get(download) === gave) return
    this.told.set(download, gave)
    this.tells.get(download)?.(gave)
  }

  /** The converter gave film of the file. */
  gave({ download }: ConvertedFile) {
    this.say(download, true)
  }

  /** It gave none, after every retry. Whoever stops asking says nothing. */
  gaveNone(
    { download }: Pick<ConvertedFile, 'download'> & Partial<ConvertedFile>,
    why: ConversionFailure,
  ) {
    if (isOfService(why)) this.say(download, false)
  }

  private readonly failed = new Map<string, ConversionFailure>()

  /** She asks for the file by hand: what only did not come may come now. A
   * refusal stands, and so does what this device could not decode. */
  again(download: string) {
    this.unavailable.delete(download)
    for (const [key, { answer }] of this.failed) {
      const [file] = JSON.parse(key) as [string]
      if (file === download && answer !== 'refused' && answer !== 'decode')
        this.failed.delete(key)
    }
  }

  /** The piece in flight can be far ahead of the picture that failed. */
  decode(file: ConvertedFile, track: string, position: number) {
    const answer = { answer: 'decode', stage: 'playback' } as const
    this.piece(file, track, position).fail(answer)
    return answer
  }

  /** Spend the last empty retry of a resume on a short lead-in (#4785).
   * Stay inside both players' back buffers and seek tolerance. Only the
   * request moves. The player clock keeps its fractional position. */
  request(
    file: ConvertedFile,
    track: string,
    at: number,
    target: number,
    last: boolean,
    answer: ConversionFailure,
  ) {
    const piece = this.piece(file, track, at)
    const resume =
      last && at === Math.floor(target) && answer.answer === 'empty'
    const start = resume ? Math.max(0, at - 3) : at
    const earlier = start < at ? this.piece(file, track, start) : undefined
    if (earlier?.previous && !piece.previous) piece.fail(answer)
    return {
      start,
      previous: piece.previous ?? (earlier?.previous && answer),
      fail: (why: ConversionFailure, reached: number) => {
        piece.fail(why)
        if (reached <= start) earlier?.fail(why)
      },
    }
  }

  piece(
    { download, quality = 'full' }: ConvertedFile,
    track: string,
    at: number,
  ) {
    const key = JSON.stringify([download, quality, track, Math.floor(at)])
    const status = this.restricted(download)
    const denied: ConversionFailure | undefined = status
      ? { answer: 'refused', stage: 'first_byte', status }
      : undefined
    return {
      previous: denied ?? this.failed.get(key),
      recovered: () => this.failed.delete(key),
      fail: (why: ConversionFailure) => {
        if (why.status === 451) this.denied.set(download, why.status)
        this.failed.set(key, why)
      },
    }
  }
}

/** A new play starts with no failed conversions. Different authorized
 * routes never share negative evidence. */
export function conversionAttempt() {
  const routes = new Map<string | undefined, ConversionFailures>()
  return (route?: string) => {
    let failures = routes.get(route)
    if (!failures) {
      failures = new ConversionFailures()
      routes.set(route, failures)
    }
    return failures
  }
}
