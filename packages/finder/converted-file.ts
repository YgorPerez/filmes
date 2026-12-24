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
  /** Real-Debrid's name for the download. */
  download: string
  /** Asks the server for it, once; undefined when there is none. */
  about: () => Promise<ConvertedFile | undefined>
  /** The same to start a play from it: undefined too while it rests. */
  ask: () => Promise<ConvertedFile | undefined>
  /** The addons name one language: the browser's first track is likely the
   * one she wants, so the play need not wait for the answer. */
  oneLanguage: boolean
  /** Its source is dropped: a question still on its way ends unheard. */
  leave: () => void
}

/** How long the page leaves what the converter gave nothing of: it refuses
 * some files (HEVC, at times), after 20 s, and in an outage every one. */
const REST_MS = 5 * 60_000
/** Different files in a row that tell an outage from a file it refuses. */
const OUTAGE = 2
const refused = new Map<string, number>()

export function converterFailed({ download }: ConvertedFile) {
  refused.set(download, Date.now() + REST_MS)
}

export const converterWorked = () => refused.clear()

/** Whether to leave the converter alone, for this download or for any. */
export function converterRests(download?: string) {
  for (const [file, until] of refused)
    if (until <= Date.now()) refused.delete(file)
  return (
    refused.size >= OUTAGE || (download !== undefined && refused.has(download))
  )
}

/** The waits before the converter is asked again for what it did not give, the
 * last one repeated: most of its failures pass in seconds, and an outage lasts
 * hours. */
const AGAIN_MS = [10_000, 20_000, 60_000, 120_000, 300_000]

/** Asks the converter again now and then (`gives`), while the page is seen,
 * until it gives film; false once `wanted` says that nobody waits for it. */
export async function converterBack(
  gives: () => Promise<boolean>,
  wanted: () => boolean,
) {
  for (let tries = 0; ; tries++) {
    const wait = AGAIN_MS[Math.min(tries, AGAIN_MS.length - 1)]
    await new Promise((resolve) => setTimeout(resolve, wait))
    if (!wanted()) return false
    if (!document.hidden && (await gives())) return wanted()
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
