// Who reads a file for the page: Real-Debrid's converter, for a link of its
// own, which no page may read (#2879), or the page itself.

import type { Conversion } from '@filmes/finder/converted-file'
import type { EmbeddedFile } from './embedded-file'

/** The file's tracks and how to play them; undefined when nobody reads it. */
export async function openTracks(
  url: string,
  converted?: Conversion,
): Promise<EmbeddedFile | undefined> {
  const file = await converted?.ask()
  if (file) {
    const stream = await import('./converted-stream')
    return stream.convertedFile(file)
  }
  const stream = await import('./embedded-audio-stream')
  return stream.openFile(url)
}

/** The file's tracks for the audio list; undefined when one audio track plays
 * as it is, or `openTracks` gives none. A converter that rests still lists
 * them (#2936): choosing one tries it again. */
export async function listTracks(url: string, converted?: Conversion) {
  const file = await openTracks(
    url,
    converted && { ...converted, ask: converted.about },
  )
  if (!file || file.tracks.length > 1 || file.tracks[0]?.converts) return file
  file.dispose()
  return undefined
}
