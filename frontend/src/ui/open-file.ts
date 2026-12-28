// Who reads a file for the page: the page itself, or, for a Real-Debrid link,
// which no page may read (#2879), its converter. With the Finder's extension
// the page reads the link too, and the converter is what is left when that
// fails (#3116). What neither gives comes through the Finder's server, as does
// a file of another host that lets no page read it (#3619, #3620).

import type { Conversion } from '@filmes/finder/converted-file'
import { leaveLink, neutralLink, readsLink } from '@filmes/finder/extension'
import {
  failureOf,
  type ConverterAnswer,
  type EmbeddedFile,
  type EmbeddedPlayback,
  type Lost,
  type SwitchFailure,
  type Unread,
} from './embedded-file'

/** Why a reader no longer gives the file. */
export type Left = {
  reader: EmbeddedFile['reader']
  reason: SwitchFailure
  /** What the converter did, when it was that. */
  said?: ConverterAnswer
}

/** What else gives the file when this page does not read it. */
export type OtherReaders = {
  /** A Real-Debrid link's converter. */
  converted?: Conversion
  /** The Finder's own path to a file no page may read. */
  proxy?: string
  /** Hears that another reader gives the file from now on. */
  moved?: (left: Left) => void
  /** Hears the tracks `listTracks` read, one that plays as it is too (#4891). */
  read?: (file: EmbeddedFile) => void
  /** Hears why the Finder's own path gave no file. */
  unread?: (why: Unread) => void
}

async function readFile(url: string, { proxy, unread }: OtherReaders = {}) {
  const stream = await import('./embedded-audio-stream')
  const path = proxy && new URL(proxy, location.href).href
  return stream.openFile(url, path, unread)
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
  others: OtherReaders = {},
): Promise<EmbeddedFile | undefined> {
  const { converted, proxy, moved } = others
  if (!converted) return readFile(url, others)
  const convert = () => convertFile(converted)
  const byFinder = proxy === undefined ? [] : [() => readLink(url, others)]
  if (readsLink(url)) {
    const file = await readFile(neutralLink(url))
    const leave = () => {
      leaveLink(url)
      return convert()
    }
    if (file) return new LinkFile(byPosition(file), [leave, ...byFinder], moved)
    leaveLink(url)
  }
  const file = await convert()
  return file ? new LinkFile(file, byFinder, moved) : readLink(url, others)
}

/** The link without its converter: hardly ever from its host. */
async function readLink(url: string, others: OtherReaders) {
  const file = await readFile(url, others)
  return file && byPosition(file)
}

/** The file's tracks for the audio list; undefined when one audio track plays
 * as it is, or `openTracks` gives none. A converter that rests still lists
 * them (#2936): choosing one tries it again. */
export async function listTracks(
  url: string,
  { converted, proxy, read }: OtherReaders = {},
) {
  const file = await openTracks(url, {
    converted: converted && { ...converted, ask: converted.about },
    proxy,
  })
  if (file) read?.(file)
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

/** Gives the file another way; undefined when it does not. */
type NextReader = () => Promise<EmbeddedFile | undefined>

/** A Real-Debrid link, which the next reader gives once one of them fails, by
 * the same track and at the same place. */
class LinkFile implements EmbeddedFile {
  private disposed = false
  private changing?: Promise<boolean>
  /** What the page read of the link holds when the converter plays it. */
  wrongColours?: boolean

  constructor(
    private file: EmbeddedFile,
    private next: NextReader[],
    private readonly moved?: (left: Left) => void,
  ) {
    this.wrongColours = file.wrongColours
  }

  get reader() {
    return this.file.reader
  }

  get tracks() {
    return this.file.tracks
  }

  get duration() {
    return this.file.duration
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

  /** Leaves `file`, once whoever plays it. Whether another reader gives the
   * link now; one that does not is asked again the next time. */
  private async leave(file: EmbeddedFile, why: Omit<Left, 'reader'>) {
    if (file === this.file) {
      this.changing ??= this.change(why).finally(
        () => (this.changing = undefined),
      )
      await this.changing
    }
    return file !== this.file && !this.disposed
  }

  private async change(why: Omit<Left, 'reader'>) {
    for (const [index, read] of this.next.entries()) {
      if (this.disposed) return false
      // One that throws is one that gives nothing: `why` is what she hears.
      const file = await read().catch(() => undefined)
      if (!file) continue
      const { reader } = this.file
      this.file.dispose()
      this.file = file
      this.next = this.next.slice(index + 1)
      this.wrongColours ||= file.wrongColours
      if (this.disposed) file.dispose()
      else this.moved?.({ reader, ...why })
      return true
    }
    return false
  }

  private async run(
    way: Place['way'],
    element: HTMLVideoElement,
    track: number,
    time: number,
    lost: Lost = () => undefined,
  ): Promise<EmbeddedPlayback> {
    const { file } = this
    if (!this.next.length) return file[way](element, track, time, lost)
    let stopped = false
    let playback: EmbeddedPlayback | undefined
    const goOn = async (reason: SwitchFailure, said?: ConverterAnswer) => {
      const place = placeOf(element, { way, at: time })
      // Its reads end, and so does what it does on a seek.
      playback?.stop()
      playback = undefined
      if ((await this.leave(file, { reason, said })) && !stopped)
        playback = await this.run(
          place.way,
          element,
          track,
          place.at,
          lost,
          // `lost` tells why the first reader stopped, as when none is left.
        ).catch(() => undefined)
      if (stopped) playback?.stop()
      else if (!playback) lost(reason, said)
    }
    try {
      playback = await file[way](
        element,
        track,
        time,
        (reason, said) => void goOn(reason, said),
      )
    } catch (error) {
      const { reason, converter: said } = failureOf(error, 'format')
      if (!(await this.leave(file, { reason, said }))) throw error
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

type Place = { way: 'play' | 'start'; at: number }

/** Where the film goes on: before its first frame the element stands at 0,
 * wherever it starts; later, from where it is. */
const placeOf = (element: HTMLVideoElement, start: Place): Place =>
  element.readyState === HTMLMediaElement.HAVE_NOTHING
    ? start
    : { way: 'play', at: element.currentTime }
