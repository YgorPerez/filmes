// The file's other audio tracks, for a browser that hides them (#2570, map
// #2567). Mediabunny reads the container by ranges and copies the video and
// the chosen audio, packet for packet and with their timestamps, into
// fragmented MP4 that Media Source Extensions play. The whole file is never in memory: reads go through a bounded cache, the
// muxer waits while the buffer is AHEAD seconds past the playhead, what is
// BEHIND it is evicted, and a seek out of the buffer cancels the copy and
// starts another at the keyframe before it. A seek while reads fail opens
// the file again, so the copy starts there once the connection is back
// (#2609). The page loads this module only when the viewer opens the audio
// list of a file the browser cannot list, or to start a file the browser may
// not open (file-start.ts, #2764).
// A Dolby track the browser cannot play is decoded and encoded again on the
// device (embedded-audio-convert.ts, #2572). The video is copied, except an
// HEVC picture the browser cannot decode, converted to H.264
// (embedded-video-convert.ts, #2878).

import {
  AppendOnlyStreamTarget,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MATROSKA,
  MP4,
  Mp4OutputFormat,
  Output,
  UrlSource,
  WEBM,
  type AudioSource,
  type EncodedPacket,
  type InputAudioTrack,
  type InputVideoTrack,
} from 'mediabunny'
import { audioRole, type EmbeddedTrack } from '@filmes/finder/embedded-audio'
import {
  conversion,
  playsNatively,
  type Conversion,
} from './embedded-audio-convert'
import {
  pictureConversion,
  type PictureConversion,
} from './embedded-video-convert'

/** Seconds of media past the playhead before the copy waits. */
const AHEAD = 30
/** Seconds before the playhead kept for a short seek back. */
const BEHIND = 15
/** The most the reader holds of the file. */
const CACHE_BYTES = 16 * 1024 * 1024
/** How long a switch may take to show its first frame. */
const SWITCH_MS = 15_000
/** The waits between reads of a file already read once, when the
 * connection drops: a second each for about 15 s, the player's stall
 * watch, so the stream goes on soon after the connection is back, as the
 * browser's own does for a direct file. */
const RECONNECT_SECONDS = Array.from({ length: 15 }, () => 1)
/** Seconds behind the latest copied packet that may not be in the buffer
 * yet: the fragment being written. */
const IN_FLIGHT = 5

/** A converted picture is judged after this long at work, and is too slow
 * when it made less film than that time. */
const PACE_MS = 20_000

/** Mediabunny's codec names as the player's labels know them (`codecName`). */
const CODECS: Record<string, string> = {
  aac: 'AAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  opus: 'Opus',
  flac: 'FLAC',
  mp3: 'MP3',
  vorbis: 'Vorbis',
}

/** Why a switch did not happen; the player says it in Portuguese. `video`
 * is a picture the browser plays only from the file as it is; `conversion`,
 * a Dolby track this device can neither play nor convert; `slow`, a picture
 * it converts slower than it plays (#2878). */
export type SwitchFailure =
  | 'format'
  | 'connection'
  | 'memory'
  | 'video'
  | 'conversion'
  | 'slow'

class EmbeddedSwitchError extends Error {
  constructor(readonly reason: SwitchFailure) {
    super('Embedded audio switch failed: ' + reason)
  }
}

/** A failure as the player tells it: the browser's buffer or the decoder's
 * memory running out is `memory`; anything else unknown, `fallback`. */
function failureOf(error: unknown, fallback: SwitchFailure) {
  if (error instanceof EmbeddedSwitchError) return error
  const text = error instanceof Error ? `${error.name} ${error.message}` : ''
  if (
    error instanceof RangeError ||
    /QuotaExceeded|out of memory|\bOOM\b/i.test(text)
  )
    return new EmbeddedSwitchError('memory')
  return new EmbeddedSwitchError(fallback)
}

export type EmbeddedFile = {
  tracks: EmbeddedTrack[]
  /** The browser cannot decode the picture as it is: played from the file,
   * it may give the sound alone (#2878). */
  pictureConverts: boolean
  /** Plays the video with `track` on `element`, from `time`. Resolves once
   * the element can play there, or rejects and leaves nothing attached;
   * `lost` hears a read that fails after that. */
  play(
    element: HTMLVideoElement,
    track: number,
    time: number,
    lost?: (reason: SwitchFailure) => void,
  ): Promise<EmbeddedPlayback>
  /** The same, without waiting for the element: the player watches its first
   * frame, and `lost` hears every failure once attached. */
  start(
    element: HTMLVideoElement,
    track: number,
    time: number,
    lost: (reason: SwitchFailure) => void,
  ): Promise<EmbeddedPlayback>
  dispose(): void
}

export type EmbeddedPlayback = { stop(): void }

/** The file as the page reads it, by ranges. Before the first read, a
 * failed fetch may be CORS: it is not retried for long. After it, a failed
 * fetch is the connection (#2579). A reader stuck on reads that fail goes
 * on reading where they stopped once the connection is back; `renew` drops
 * them and opens the file again (#2609). */
class Reader {
  read = false
  /** A read failed, and nothing came since. */
  failing = false
  input: Input

  constructor(private readonly url: string) {
    this.input = this.open()
  }

  private open(): Input {
    const input: Input = new Input({
      source: new UrlSource(this.url, {
        maxCacheSize: CACHE_BYTES,
        fetchFn: async (...args) => {
          const response = await fetch(...args)
          if (input === this.input) this.failing = false
          return response
        },
        getRetryDelay: (attempts, error) => {
          if (input === this.input && error instanceof TypeError)
            this.failing = true
          return this.read && error instanceof TypeError
            ? (RECONNECT_SECONDS[attempts - 1] ?? null)
            : attempts < 2
              ? 1
              : null
        },
        handleUnhandledError: () => undefined,
      }),
      formats: [MATROSKA, WEBM, MP4],
    })
    return input
  }

  async tracks() {
    const [video, audio] = await Promise.all([
      this.input.getPrimaryVideoTrack(),
      this.input.getAudioTracks(),
    ])
    return { video, audio }
  }

  /** `pair` from the file opened again. Reads of the old one end: only a
   * cancelled copy may still be on it. */
  async renew(pair: Pair): Promise<Pair> {
    this.input.dispose()
    this.input = this.open()
    this.failing = false
    const { video, audio } = await this.tracks()
    const sound = audio.find((track) => track.id === pair.audio.id)
    if (!video || !sound) throw new EmbeddedSwitchError('format')
    return { ...pair, video, audio: sound }
  }

  dispose() {
    this.input.dispose()
  }
}

/** The file's tracks for the audio list; undefined when one audio track plays
 * as it is, or `openFile` gives none. */
export async function inspect(url: string): Promise<EmbeddedFile | undefined> {
  const file = await openFile(url)
  if (!file || file.tracks.length > 1 || file.tracks[0]?.converts) return file
  file.dispose()
  return undefined
}

/** Reads the file's tracks; undefined when it has no video or no audio, or
 * cannot be read from this page (CORS, no ranges, another format). */
export async function openFile(url: string): Promise<EmbeddedFile | undefined> {
  const reader = new Reader(url)
  try {
    const { video, audio } = await reader.tracks()
    reader.read = true
    if (!video || !audio.length) {
      reader.dispose()
      return undefined
    }
    const converts = await Promise.all(
      audio.map(async (track) => !(await playsNatively(track))),
    )
    const pictureConverts = !(await playsPicture(video))
    const duration = await reader.input.computeDuration()
    const chosen = async (id: number) => {
      // The reader may have opened the file again since.
      const current = await reader.tracks()
      const index = current.audio.findIndex((track) => track.id === id)
      if (index < 0 || !current.video) throw new EmbeddedSwitchError('format')
      return {
        video: current.video,
        audio: current.audio[index]!,
        convert: converts[index]!,
      }
    }
    return {
      pictureConverts,
      tracks: audio.map((track, index) => ({
        id: track.id,
        position: index + 1,
        language: track.languageCode,
        label: track.name ?? undefined,
        channels: track.numberOfChannels,
        codec: track.codec ? (CODECS[track.codec] ?? track.codec) : undefined,
        role: audioRole({
          language: track.languageCode,
          name: track.name,
          disposition: track.disposition,
        }),
        ...(converts[index] ? { converts: true as const } : {}),
      })),
      play: async (element, id, time, lost) => {
        const stream = await begin(element, reader, await chosen(id), duration)
        try {
          stream.seek(time)
          await stream.ready(time)
        } catch (error) {
          stream.stop()
          throw failureOf(error, 'format')
        }
        stream.lost = (error) => lost?.(error.reason)
        return stream
      },
      start: async (element, id, time, lost) => {
        const stream = await begin(element, reader, await chosen(id), duration)
        stream.lost = (error) => lost(error.reason)
        stream.seek(time)
        return stream
      },
      dispose: () => reader.dispose(),
    }
  } catch {
    reader.dispose()
    return undefined
  }
}

/** The video and the audio a stream writes; `conversion` is there when the
 * audio is decoded and encoded again, and `pictures`, when the video is. */
type Pair = {
  video: InputVideoTrack
  audio: InputAudioTrack
  conversion?: Conversion
  pictures?: PictureConversion
}

/** The pair, with how to convert its audio when the browser cannot play it.
 * The video goes first: when MSE refuses it, no decoder is loaded and the
 * player can look for another source. */
async function prepare(
  video: InputVideoTrack,
  audio: InputAudioTrack,
  convert: boolean,
) {
  const { codec: picture, pictures } = await pictureCodec(video)
  const converted = convert ? await convertedAudio(audio) : undefined
  const sound = converted?.codec ?? (await audio.getCodecParameterString())
  const type = `video/mp4; codecs="${picture}, ${sound}"`
  if (!sound || !MediaSource.isTypeSupported(type))
    throw new EmbeddedSwitchError('format')
  return { type, pair: { video, audio, conversion: converted, pictures } }
}

/** Whether MSE takes the video alone, as it is. */
async function playsPicture(video: InputVideoTrack) {
  const codec = await video.getCodecParameterString()
  return !!codec && MediaSource.isTypeSupported(`video/mp4; codecs="${codec}"`)
}

/** The codec MSE gets for the video: the file's own, or what the page
 * converts it to. */
async function pictureCodec(
  video: InputVideoTrack,
): Promise<{ codec: string; pictures?: PictureConversion }> {
  if (await playsPicture(video))
    return { codec: (await video.getCodecParameterString())! }
  const pictures = await pictureConversion(video)
  if (!pictures) throw new EmbeddedSwitchError('video')
  return { codec: pictures.codec, pictures }
}

/** How to convert `audio`, or the switch fails as `conversion`. */
async function convertedAudio(audio: InputAudioTrack) {
  const converted = await conversion(audio)
  if (!converted) throw new EmbeddedSwitchError('conversion')
  return converted
}

/** The element plays `media`; its URL goes once the two are bound, or the
 * element refuses it. */
async function attach(element: HTMLVideoElement, media: MediaSource) {
  const url = URL.createObjectURL(media)
  const stop = new AbortController()
  try {
    await new Promise<void>((resolve, reject) => {
      media.addEventListener('sourceopen', () => resolve(), stop)
      element.addEventListener(
        'error',
        () => reject(new EmbeddedSwitchError('format')),
        stop,
      )
      element.src = url
    })
  } finally {
    stop.abort()
    URL.revokeObjectURL(url)
  }
}

/** A stream of `tracks` attached to `element`, before its first copy. */
async function begin(
  element: HTMLVideoElement,
  reader: Reader,
  tracks: { video: InputVideoTrack; audio: InputAudioTrack; convert: boolean },
  duration: number,
) {
  const { type, pair } = await prepare(
    tracks.video,
    tracks.audio,
    tracks.convert,
  )
  const media = new MediaSource()
  const stream = new Stream(element, media, reader, pair)
  try {
    await attach(element, media)
    media.duration = duration
    stream.open(media.addSourceBuffer(type))
  } catch (error) {
    stream.stop()
    throw failureOf(error, 'format')
  }
  return stream
}

/** What goes into the audio track: the file's packets, or the samples
 * decoded from them for the encoder. */
type Sound = EncodedPacket | AudioSample

/** The audio's packets from the one at or before `from`. */
async function copied(audio: InputAudioTrack, from: number) {
  const sink = new EncodedPacketSink(audio)
  const first = (await sink.getPacket(from)) ?? (await sink.getFirstPacket())
  return first ? sink.packets(first) : undefined
}

/** The audio decoded from `from`: a few samples ahead at most. A failure of
 * the decoder is the conversion's; a failed read, the connection's. */
async function* decoded(audio: InputAudioTrack, from: number) {
  const samples = new AudioSampleSink(audio).samples(from)
  try {
    for (;;) {
      let next: IteratorResult<AudioSample, void>
      try {
        next = await samples.next()
      } catch (error) {
        throw failureOf(
          error,
          error instanceof TypeError ? 'connection' : 'conversion',
        )
      }
      if (next.done) return
      yield next.value
    }
  } finally {
    await samples.return()
  }
}

/** Both tracks' runs, from the keyframe at or before `from`. */
async function runs(pair: Pair, from: number) {
  const videoSink = new EncodedPacketSink(pair.video)
  const key =
    (await videoSink.getKeyPacket(from)) ??
    (await videoSink.getFirstKeyPacket())
  if (!key) return undefined
  return {
    pictures: pair.pictures?.packets(key.timestamp) ?? videoSink.packets(key),
    sounds: pair.conversion
      ? decoded(pair.audio, key.timestamp)
      : await copied(pair.audio, key.timestamp),
  }
}

type Next = IteratorResult<{ timestamp: number }, unknown>

/** Whether the next picture goes before the next sound. */
function pictureFirst(
  picture: IteratorResult<EncodedPacket, unknown>,
  sound: Next | undefined,
): picture is IteratorYieldResult<EncodedPacket> {
  if (picture.done) return false
  return (
    !sound || sound.done || picture.value.timestamp <= sound.value.timestamp
  )
}

type Item =
  | { kind: 'video'; item: EncodedPacket }
  | { kind: 'audio'; item: Sound }

/** Both tracks in one run, by time, from the keyframe at or before `from`. */
async function* interleave(pair: Pair, from: number): AsyncGenerator<Item> {
  const run = await runs(pair, from)
  if (!run) return
  const { pictures, sounds } = run
  try {
    let picture = await pictures.next()
    let sound = await sounds?.next()
    while (!picture.done || (sound && !sound.done)) {
      if (pictureFirst(picture, sound)) {
        yield { kind: 'video', item: picture.value }
        picture = await pictures.next()
      } else if (sound && !sound.done) {
        yield { kind: 'audio', item: sound.value }
        sound = await sounds!.next()
      }
    }
  } finally {
    await pictures.return(undefined)
    await sounds?.return(undefined)
  }
}

/** Adds packets to `add`, with `meta` on the first one only, asked for when
 * it comes: an encoder tells its config with it. */
function withFirstMeta<M>(
  add: (packet: EncodedPacket, meta?: M) => Promise<void>,
  meta: () => M,
) {
  let first = true
  return async (packet: EncodedPacket) => {
    await add(packet, first ? meta() : undefined)
    first = false
  }
}

/** A decoded sample nobody will encode goes back to the browser at once. */
function release(sound: Sound) {
  if (sound instanceof AudioSample) sound.close()
}

/** How a sound joins the track: a sample is encoded, then let go; a packet
 * is copied, with the decoder config on the first. An encoder the browser
 * turns down only once it starts fails the conversion. */
function soundAdder(sounds: AudioSource, config: AudioDecoderConfig | null) {
  if (sounds instanceof AudioSampleSource)
    return async (sound: Sound) => {
      try {
        if (sound instanceof AudioSample) await sounds.add(sound)
      } catch (error) {
        throw failureOf(error, 'conversion')
      } finally {
        release(sound)
      }
    }
  const packets = sounds as EncodedAudioPacketSource
  const add = withFirstMeta(packets.add.bind(packets), () => ({
    decoderConfig: config!,
  }))
  return (sound: Sound) =>
    sound instanceof AudioSample ? Promise.resolve() : add(sound)
}

/** How fast a converted picture is made, the waits for room left out. */
class Pace {
  private since?: number
  private from = 0
  private rest = 0

  rested(ms: number) {
    this.rest += ms
  }

  /** A picture at `timestamp` was made; throws once they come too slowly. */
  made(timestamp: number) {
    const now = performance.now()
    if (this.since === undefined) {
      this.since = now
      this.from = timestamp
    }
    const worked = now - this.since - this.rest
    if (worked < PACE_MS) return
    if ((timestamp - this.from) * 1000 < worked)
      throw new EmbeddedSwitchError('slow')
    // Judged again from here: a device may slow down later.
    this.since = now
    this.from = timestamp
    this.rest = 0
  }
}

class Stream {
  private buffer?: SourceBuffer
  private run?: AbortController
  /** Where the copy in flight started, and the latest time it reached. */
  private from = 0
  private reached = 0
  private failure?: EmbeddedSwitchError
  /** A write the buffer refused: the muxer passes on an error of its own. */
  private refused?: EmbeddedSwitchError
  private failed?: (error: EmbeddedSwitchError) => void
  /** Hears a failure once the element plays. */
  lost?: (error: EmbeddedSwitchError) => void
  private readonly stopped = new AbortController()
  /** The pair in the file as it is open now, or while it opens again: every
   * copy waits for the last opening, never on the tracks it dropped. */
  private current: Pair | Promise<Pair>

  constructor(
    private readonly element: HTMLVideoElement,
    private readonly media: MediaSource,
    private readonly reader: Reader,
    private readonly pair: Pair,
  ) {
    this.current = pair
  }

  open(buffer: SourceBuffer) {
    this.buffer = buffer
    buffer.mode = 'segments'
    const { signal } = this.stopped
    this.element.addEventListener('seeking', () => this.followSeek(), {
      signal,
    })
  }

  /** Resolves once the element can play at `time`; rejects on a failure. */
  ready(time: number) {
    const { element } = this
    return new Promise<void>((resolve, reject) => {
      const stop = new AbortController()
      const done = (error?: EmbeddedSwitchError) => {
        stop.abort()
        window.clearTimeout(deadline)
        if (error) reject(error)
        else resolve()
      }
      const check = (event?: Event) => {
        // A fresh element starts at 0; the copy starts at `time`.
        if (
          event?.type === 'loadedmetadata' &&
          Math.abs(element.currentTime - time) > 0.5
        )
          element.currentTime = time
        if (element.error) done(new EmbeddedSwitchError('format'))
        else if (
          element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA &&
          this.covers(time)
        )
          done()
      }
      const deadline = window.setTimeout(
        () => done(new EmbeddedSwitchError('connection')),
        SWITCH_MS,
      )
      this.failed = done
      if (this.failure) return done(this.failure)
      const events = ['loadedmetadata', 'loadeddata', 'canplay', 'progress']
      for (const name of [...events, 'seeked', 'error'])
        element.addEventListener(name, check, { signal: stop.signal })
      check()
    })
  }

  private covers(time: number) {
    const ranges = this.element.buffered
    for (let index = 0; index < ranges.length; index++)
      if (ranges.start(index) <= time + 0.5 && ranges.end(index) > time)
        return true
    return false
  }

  /** A seek the copy in flight will reach soon keeps it; any other starts
   * a new one there. Behind what the copy reached, only its last seconds
   * may still be on their way to the buffer: further back was evicted, and
   * waiting for it stalls until the player reloads (#2579). */
  private followSeek() {
    const time = this.element.currentTime
    const coming =
      time >= Math.max(this.from, this.reached - IN_FLIGHT) &&
      time <= this.reached + 5
    if (!this.covers(time) && !coming) this.seek(time)
  }

  /** Cancels the copy in flight and starts one at `time`; while reads
   * fail, from a fresh reader, never behind the reads that failed. */
  seek(time: number) {
    if (this.reader.failing) this.current = this.reader.renew(this.pair)
    this.run?.abort()
    const run = new AbortController()
    this.run = run
    this.from = time
    this.reached = time
    const buffer = this.buffer
    try {
      if (buffer && this.media.readyState === 'open') buffer.abort()
    } catch {
      // A removal in progress: the new copy waits for it (`update`).
    }
    void this.copy(time, run.signal).catch((error: unknown) => {
      if (run.signal.aborted) return
      const failure = this.refused ?? failureOf(error, 'connection')
      this.failure = failure
      if (this.lost) this.lost(failure)
      else this.failed?.(failure)
    })
  }

  private async copy(from: number, signal: AbortSignal) {
    const pair = await this.current
    if (signal.aborted) return
    const remux = await this.remux(pair, signal)
    const pace = pair.pictures && new Pace()
    for await (const { kind, item } of interleave(pair, from)) {
      if (kind === 'video') pace?.made(item.timestamp)
      const waited = performance.now()
      await this.room(item.timestamp, signal)
      pace?.rested(performance.now() - waited)
      if (signal.aborted) {
        if (kind === 'audio') release(item)
        return
      }
      this.reached = Math.max(this.reached, item.timestamp)
      if (kind === 'video') await remux.video(item)
      else await remux.audio(item)
    }
    if (signal.aborted) return
    await remux.finalize()
    await this.end(signal)
  }

  /** The fragmented MP4 the copy writes into the buffer; `signal` cancels it. */
  private async remux(pair: Pair, signal: AbortSignal) {
    const target = new AppendOnlyStreamTarget(
      new WritableStream<Uint8Array>({
        write: (chunk) => this.append(chunk, signal),
      }),
    )
    const output = new Output({
      format: new Mp4OutputFormat({
        fastStart: 'fragmented',
        minimumFragmentDuration: 1,
      }),
      target,
    })
    const { video, audio, conversion, pictures: converted } = pair
    const pictures = new EncodedVideoPacketSource(
      converted ? 'avc' : video.codec!,
    )
    const sounds: AudioSource =
      conversion?.source() ?? new EncodedAudioPacketSource(audio.codec!)
    output.addVideoTrack(pictures)
    output.addAudioTrack(sounds)
    const cancel = () => void output.cancel().catch(() => undefined)
    signal.addEventListener('abort', cancel, { once: true })
    await output.start()
    const [videoConfig, audioConfig] = await Promise.all([
      video.getDecoderConfig(),
      conversion ? null : audio.getDecoderConfig(),
    ])
    if (!videoConfig || (!conversion && !audioConfig))
      throw new EmbeddedSwitchError('format')
    return {
      video: withFirstMeta(pictures.add.bind(pictures), () => ({
        decoderConfig: converted?.config() ?? videoConfig,
      })),
      audio: soundAdder(sounds, audioConfig),
      finalize: async () => {
        await output.finalize()
        signal.removeEventListener('abort', cancel)
      },
    }
  }

  /** Ends the stream once the last append lands, unless cancelled. */
  private async end(signal: AbortSignal) {
    if (signal.aborted || this.media.readyState !== 'open') return
    await this.idle()
    if (!signal.aborted && this.media.readyState === 'open')
      this.media.endOfStream()
  }

  /** Where the element plays. A fresh one says 0 until the first fragment
   * gives it metadata and `ready` moves it: the copy's start stands in, or
   * a copy far into the film waits for a playhead its own packets would
   * move, and the switch times out (#2617). */
  private playhead() {
    const { element } = this
    return element.readyState === HTMLMediaElement.HAVE_NOTHING
      ? Math.max(element.currentTime, this.from)
      : element.currentTime
  }

  /** Waits while the buffer holds AHEAD seconds past the playhead. */
  private room(timestamp: number, signal: AbortSignal) {
    const { element } = this
    if (timestamp <= this.playhead() + AHEAD) return
    return new Promise<void>((resolve) => {
      const stop = new AbortController()
      const check = () => {
        if (signal.aborted || timestamp <= this.playhead() + AHEAD) {
          stop.abort()
          resolve()
        }
      }
      element.addEventListener('timeupdate', check, { signal: stop.signal })
      element.addEventListener('seeking', check, { signal: stop.signal })
      signal.addEventListener('abort', check, { signal: stop.signal })
      this.stopped.signal.addEventListener('abort', () => resolve(), {
        signal: stop.signal,
      })
    })
  }

  private idle() {
    const buffer = this.buffer
    if (!buffer?.updating) return
    return new Promise<void>((resolve) =>
      buffer.addEventListener('updateend', () => resolve(), { once: true }),
    )
  }

  /** One change to the buffer, never one of a copy already cancelled. */
  private async update(
    change: (buffer: SourceBuffer) => void,
    signal: AbortSignal,
  ) {
    const buffer = this.buffer
    await this.idle()
    if (!buffer || signal.aborted || this.stopped.signal.aborted) return
    const done = new Promise<void>((resolve) =>
      buffer.addEventListener('updateend', () => resolve(), { once: true }),
    )
    change(buffer)
    await done
  }

  /** What is BEHIND seconds before the playhead goes first. */
  private async evict(signal: AbortSignal) {
    const ranges = this.buffer?.buffered
    const until = this.element.currentTime - BEHIND
    if (!ranges?.length || ranges.start(0) >= until) return
    await this.update((buffer) => buffer.remove(0, until), signal)
  }

  private async append(chunk: Uint8Array, signal: AbortSignal) {
    await this.evict(signal)
    try {
      await this.update(
        (buffer) =>
          // Mediabunny writes into plain ArrayBuffers, never shared ones.
          buffer.appendBuffer(chunk as Uint8Array<ArrayBuffer>),
        signal,
      )
    } catch (error) {
      if (
        !(error instanceof DOMException && error.name === 'QuotaExceededError')
      )
        throw error
      // The browser's buffer is full even after eviction.
      this.refused = new EmbeddedSwitchError('memory')
      throw this.refused
    }
  }

  stop() {
    this.stopped.abort()
    this.run?.abort()
    this.failed = undefined
  }
}
