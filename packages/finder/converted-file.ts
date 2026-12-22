// Real-Debrid's converted version of a file (#2879): what the server says of
// it. Its plain links send no CORS header, so a page cannot read their audio
// tracks; the converted ones do, as H.264 and AAC.

export type ConvertedFile = {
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
  /** Asks the server for it, once; undefined when there is none. */
  ask: () => Promise<ConvertedFile | undefined>
  /** The addons name one language: the browser's first track is likely the
   * one she wants, so the play need not wait for the answer. */
  oneLanguage: boolean
}

/** How long the page leaves a converter that gave nothing: its outages
 * refuse every file, some after 20 s. */
const REST_MS = 5 * 60_000
let restsUntil = 0

export const converterFailed = () => {
  restsUntil = Date.now() + REST_MS
}

export const converterRests = () => Date.now() < restsUntil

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
