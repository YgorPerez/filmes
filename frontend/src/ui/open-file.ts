// Who reads a file for the page: the page itself, or, for a Real-Debrid link,
// which no page may read (#2879), its converter. With the Finder's extension
// the page reads the link too, and the converter is what is left when that
// fails (#3116).

import type { Conversion } from '@filmes/finder/converted-file'
import { leaveLink, neutralLink, readsLink } from '@filmes/finder/extension'
import { pictureTooSlow } from '@filmes/finder/picture-conversion'
import type {
  EmbeddedFile,
  EmbeddedPlayback,
  SwitchFailure,
} from './embedded-file'

async function readFile(url: string) {
  const stream = await import('./embedded-audio-stream')
  return stream.openFile(url)
}

/** The file as the converter gives it; undefined when it gives none. */
async function convertFile({ ask }: Conversion) {
  const file = await ask()
  if (!file) return undefined
  const stream = await import('./converted-stream')
  return stream.convertedFile(file)
}

/** The file's tracks and how to play them; undefined when nobody reads it. */
export async function openTracks(
  url: string,
  converted?: Conversion,
): Promise<EmbeddedFile | undefined> {
  if (!converted) return readFile(url)
  if (!readsLink(url)) return (await convertFile(converted)) ?? readFile(url)
  const file = await readFile(neutralLink(url))
  if (file) return new LinkFile(url, byPosition(file), converted)
  leaveLink(url)
  return convertFile(converted)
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

/** `file` with its tracks numbered from 1, in order, as the converter's are:
 * a track is the same one whoever reads the link. */
function byPosition(file: EmbeddedFile): EmbeddedFile {
  const own = (position: number) =>
    file.tracks.find((track) => track.position === position)?.id ?? position
  return {
    ...file,
    tracks: file.tracks.map((track) => ({ ...track, id: track.position })),
    play: (element, track, time, lost) =>
      file.play(element, own(track), time, lost),
    start: (element, track, time, lost) =>
      file.start(element, own(track), time, lost),
  }
}

/** A Real-Debrid link the page reads, until a read of it fails: from there
 * on, the converter gives the same track. */
class LinkFile implements EmbeddedFile {
  private disposed = false
  private changing?: Promise<boolean>

  constructor(
    private readonly url: string,
    private file: EmbeddedFile,
    private readonly converted: Conversion,
  ) {}

  get reader() {
    return this.file.reader
  }

  get tracks() {
    return this.file.tracks
  }

  get pictureConverts() {
    return this.file.pictureConverts
  }

  gives(track: number, time: number) {
    return this.file.gives?.(track, time) ?? Promise.resolve(true)
  }

  play: EmbeddedFile['play'] = (element, track, time, lost) =>
    this.run('play', element, track, time, lost)

  start: EmbeddedFile['start'] = (element, track, time, lost) =>
    this.run('start', element, track, time, lost)

  dispose() {
    this.disposed = true
    this.file.dispose()
  }

  /** The converter's file in place of the page's own reading, once. */
  private convert() {
    this.changing ??= (async () => {
      leaveLink(this.url)
      const file = await convertFile(this.converted).catch(() => undefined)
      if (!file) return false
      this.file.dispose()
      this.file = file
      if (this.disposed) file.dispose()
      return !this.disposed
    })()
    return this.changing
  }

  private async run(
    way: 'play' | 'start',
    element: HTMLVideoElement,
    track: number,
    time: number,
    lost?: (reason: SwitchFailure) => void,
  ): Promise<EmbeddedPlayback> {
    const { file } = this
    if (file.reader === 'converter')
      return file[way](element, track, time, (reason) => lost?.(reason))
    let stopped = false
    let playback: EmbeddedPlayback | undefined
    const leave = async (reason: SwitchFailure) => {
      if (stopped) return
      if (reason === 'slow') pictureTooSlow()
      // Before its first frame the element stands at 0, wherever it starts;
      // later, the film goes on from where it is.
      const begun = element.readyState !== HTMLMediaElement.HAVE_NOTHING
      const at = begun ? element.currentTime : time
      const next =
        (await this.convert()) && !stopped
          ? await this.file[begun ? 'play' : way](element, track, at, (why) =>
              lost?.(why),
            ).catch(() => undefined)
          : undefined
      if (!next) return stopped || lost?.(reason)
      if (stopped) next.stop()
      else playback = next
    }
    try {
      playback = await file[way](
        element,
        track,
        time,
        (reason) => void leave(reason),
      )
    } catch (error) {
      if (!(await this.convert())) throw error
      return this.run(way, element, track, time, lost)
    }
    return {
      stop: () => {
        stopped = true
        playback?.stop()
      },
    }
  }
}
