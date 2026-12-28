// The files the debrid's converter failed, left for last for every Casa
// (#4918). A download is of one account, and the torrent's file is the same
// for all of them: the server ties the two when it opens a file for a page.
// A page only says which download failed. The server asks the converter for
// that file itself, so nobody marks a file for the others. In memory, with
// nothing of who asked: a file and its result.
import type { Stream } from './addons/stremio'
import { converterVerdict, type ConverterKey } from './converter-state'
import type { ConverterVerdict } from './converter-verdict'
import { mayBeDefinite, playbackFile } from './playback-file'

const MINUTE = 60_000
/** How long each result of a file is worth. Only `down` puts it last; the
 * others keep it from being asked for again at every word of a page. */
const WORTH: Record<ConverterVerdict, number> = {
  down: 60 * MINUTE,
  up: 10 * MINUTE,
  unknown: MINUTE,
}
const MOST = 5000

/** The file behind each download that a page got, newest last. */
const files = new Map<string, string>()
const results = new Map<string, { verdict: ConverterVerdict; until: number }>()

function keep<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key)
  map.set(key, value)
  if (map.size > MOST) map.delete(map.keys().next().value!)
}

const resultOf = (file: string) => {
  const result = results.get(file)
  if (result && result.until > Date.now()) return result.verdict
  results.delete(file)
  return undefined
}

const found = (file: string, verdict: ConverterVerdict) =>
  keep(results, file, { verdict, until: Date.now() + WORTH[verdict] })

/** A page got `download`, which is of `file` (`definiteFile`). Without one,
 * the listing may stand for another file, and it is never marked. */
export function openedForPage(download?: string, file?: string) {
  if (download && file) keep(files, download, file)
}

/** Whether the converter failed the file in the last hour. */
export const converterFailedFile = (source: Stream) =>
  results.size > 0 &&
  mayBeDefinite(source) &&
  resultOf(playbackFile(source)) === 'down'

/** Whether `download` is of a file the converter failed in the last hour: what
 * it does with that one again says nothing of the service. */
export function failedDownload(download: string) {
  const file = files.get(download)
  return file !== undefined && resultOf(file) === 'down'
}

/** A page says that the converter gave none of `download`. With the service
 * up, the server asks for the file through the same account. */
export async function checkFailedFile(client: ConverterKey, download: string) {
  const file = files.get(download)
  if (!file || !client.checkConverted || resultOf(file)) return
  // Whoever says it again meanwhile asks for nothing.
  found(file, 'unknown')
  if ((await converterVerdict(client)) !== 'up') return
  // It never throws: the client logs why it could not tell.
  found(file, await client.checkConverted(download))
}

/** Forgets it all: for tests. */
export function forgetConverterFiles() {
  files.clear()
  results.clear()
}
