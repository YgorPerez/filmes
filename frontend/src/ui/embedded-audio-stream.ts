// The file's other audio tracks, for a browser that hides them (#2570, map
// #2567). Mediabunny reads the container by ranges and copies the video and
// the chosen audio, packet for packet and with their timestamps, into
// fragmented MP4 that Media Source Extensions play. Nothing is re-encoded and
// the whole file is never in memory: reads go through a bounded cache, the
// muxer waits while the buffer is AHEAD seconds past the playhead, what is
// BEHIND it is evicted, and a seek out of the buffer cancels the copy and
// starts another at the keyframe before it. The page loads this module only
// when the viewer opens the audio list of a file the browser cannot list.

import {
  AppendOnlyStreamTarget,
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
  type EncodedPacket,
  type InputAudioTrack,
  type InputVideoTrack,
} from 'mediabunny'
import { audioRole, type EmbeddedTrack } from '@filmes/finder/embedded-audio'

/** Seconds of media past the playhead before the copy waits. */
const AHEAD = 30
/** Seconds before the playhead kept for a short seek back. */
const BEHIND = 15
/** The most the reader holds of the file. */
const CACHE_BYTES = 16 * 1024 * 1024
/** How long a switch may take to show its first frame. */
const SWITCH_MS = 15_000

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

/** Why a switch did not happen; the player says it in Portuguese. */
export type SwitchFailure = 'format' | 'connection' | 'memory'

class EmbeddedSwitchError extends Error {
  constructor(readonly reason: SwitchFailure) {
    super('Embedded audio switch failed: ' + reason)
  }
}

export type EmbeddedFile = {
  tracks: EmbeddedTrack[]
  /** Plays the video with `track` on `element`, from `time`. Resolves once
   * the element can play there, or rejects and leaves nothing attached;
   * `lost` hears a read that fails after that. */
  play(
    element: HTMLVideoElement,
    track: number,
    time: number,
    lost?: (reason: SwitchFailure) => void,
  ): Promise<EmbeddedPlayback>
  dispose(): void
}

export type EmbeddedPlayback = { stop(): void }

/** Reads the file's tracks; undefined when it has one audio track, no video,
 * or cannot be read from this page (CORS, no ranges, another format). */
export async function inspect(url: string): Promise<EmbeddedFile | undefined> {
  const input = new Input({
    source: new UrlSource(url, {
      maxCacheSize: CACHE_BYTES,
      getRetryDelay: (attempts) => (attempts < 2 ? 1 : null),
      handleUnhandledError: () => undefined,
    }),
    formats: [MATROSKA, WEBM, MP4],
  })
  try {
    const video = await input.getPrimaryVideoTrack()
    const audio = await input.getAudioTracks()
    if (!video || audio.length < 2) {
      input.dispose()
      return undefined
    }
    const duration = await input.computeDuration()
    return {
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
      })),
      play: async (element, id, time, lost) => {
        const chosen = audio.find((track) => track.id === id)
        if (!chosen) throw new EmbeddedSwitchError('format')
        return start(element, video, chosen, duration, time, lost)
      },
      dispose: () => input.dispose(),
    }
  } catch {
    input.dispose()
    return undefined
  }
}

async function mimeType(video: InputVideoTrack, audio: InputAudioTrack) {
  const codecs = [
    await video.getCodecParameterString(),
    await audio.getCodecParameterString(),
  ]
  const type = `video/mp4; codecs="${codecs.join(', ')}"`
  if (codecs.some((codec) => !codec) || !MediaSource.isTypeSupported(type))
    throw new EmbeddedSwitchError('format')
  return type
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

async function start(
  element: HTMLVideoElement,
  video: InputVideoTrack,
  audio: InputAudioTrack,
  duration: number,
  time: number,
  lost?: (reason: SwitchFailure) => void,
): Promise<EmbeddedPlayback> {
  const type = await mimeType(video, audio)
  const media = new MediaSource()
  const stream = new Stream(element, media, video, audio)
  try {
    await attach(element, media)
    media.duration = duration
    stream.open(media.addSourceBuffer(type))
    stream.seek(time)
    await stream.ready(time)
    stream.lost = (error) => lost?.(error.reason)
  } catch (error) {
    stream.stop()
    throw error instanceof EmbeddedSwitchError
      ? error
      : new EmbeddedSwitchError('format')
  }
  return {
    stop() {
      stream.stop()
    },
  }
}

type Kind = 'video' | 'audio'

/** Both tracks' packet runs, from the keyframe at or before `from`. */
async function packetRuns(
  video: InputVideoTrack,
  audio: InputAudioTrack,
  from: number,
) {
  const videoSink = new EncodedPacketSink(video)
  const audioSink = new EncodedPacketSink(audio)
  const key =
    (await videoSink.getKeyPacket(from)) ??
    (await videoSink.getFirstKeyPacket())
  if (!key) return undefined
  const first =
    (await audioSink.getPacket(key.timestamp)) ??
    (await audioSink.getFirstPacket())
  return {
    pictures: videoSink.packets(key),
    sounds: first ? audioSink.packets(first) : undefined,
  }
}

type Next = IteratorResult<EncodedPacket, unknown>

/** Whether the next picture goes before the next sound. */
function pictureFirst(
  picture: Next,
  sound: Next | undefined,
): picture is IteratorYieldResult<EncodedPacket> {
  if (picture.done) return false
  return (
    !sound || sound.done || picture.value.timestamp <= sound.value.timestamp
  )
}

/** Both tracks' packets in one run, by time, from the keyframe at or before
 * `from`. */
async function* interleave(
  video: InputVideoTrack,
  audio: InputAudioTrack,
  from: number,
): AsyncGenerator<[Kind, EncodedPacket]> {
  const runs = await packetRuns(video, audio, from)
  if (!runs) return
  const { pictures, sounds } = runs
  try {
    let picture = await pictures.next()
    let sound = await sounds?.next()
    while (!picture.done || (sound && !sound.done)) {
      if (pictureFirst(picture, sound)) {
        yield ['video', picture.value]
        picture = await pictures.next()
      } else if (sound && !sound.done) {
        yield ['audio', sound.value]
        sound = await sounds!.next()
      }
    }
  } finally {
    await pictures.return(undefined)
    await sounds?.return(undefined)
  }
}

/** Adds packets to `add`, with `meta` on the first one only. */
function withFirstMeta<M>(
  add: (packet: EncodedPacket, meta?: M) => Promise<void>,
  meta: M,
) {
  let first = true
  return async (packet: EncodedPacket) => {
    await add(packet, first ? meta : undefined)
    first = false
  }
}

class Stream {
  private buffer?: SourceBuffer
  private run?: AbortController
  /** Where the copy in flight started, and the latest time it reached. */
  private from = 0
  private reached = 0
  private failure?: EmbeddedSwitchError
  private failed?: (error: EmbeddedSwitchError) => void
  /** Hears a failure once the element plays. */
  lost?: (error: EmbeddedSwitchError) => void
  private readonly stopped = new AbortController()

  constructor(
    private readonly element: HTMLVideoElement,
    private readonly media: MediaSource,
    private readonly video: InputVideoTrack,
    private readonly audio: InputAudioTrack,
  ) {}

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
   * a new one there. */
  private followSeek() {
    const time = this.element.currentTime
    const coming = time >= this.from && time <= this.reached + 5
    if (!this.covers(time) && !coming) this.seek(time)
  }

  /** Cancels the copy in flight and starts one at `time`. */
  seek(time: number) {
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
      const failure =
        error instanceof EmbeddedSwitchError
          ? error
          : new EmbeddedSwitchError('connection')
      this.failure = failure
      if (this.lost) this.lost(failure)
      else this.failed?.(failure)
    })
  }

  private async copy(from: number, signal: AbortSignal) {
    const remux = await this.remux(signal)
    for await (const [kind, packet] of interleave(
      this.video,
      this.audio,
      from,
    )) {
      if (signal.aborted) return
      await this.room(packet.timestamp, signal)
      if (signal.aborted) return
      this.reached = Math.max(this.reached, packet.timestamp)
      await remux[kind](packet)
    }
    if (signal.aborted) return
    await remux.finalize()
    await this.end(signal)
  }

  /** The fragmented MP4 the copy writes into the buffer; `signal` cancels it. */
  private async remux(signal: AbortSignal) {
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
    const pictures = new EncodedVideoPacketSource(this.video.codec!)
    const sounds = new EncodedAudioPacketSource(this.audio.codec!)
    output.addVideoTrack(pictures)
    output.addAudioTrack(sounds)
    const cancel = () => void output.cancel().catch(() => undefined)
    signal.addEventListener('abort', cancel, { once: true })
    await output.start()
    const [videoConfig, audioConfig] = await Promise.all([
      this.video.getDecoderConfig(),
      this.audio.getDecoderConfig(),
    ])
    if (!videoConfig || !audioConfig) throw new EmbeddedSwitchError('format')
    return {
      video: withFirstMeta(pictures.add.bind(pictures), {
        decoderConfig: videoConfig,
      }),
      audio: withFirstMeta(sounds.add.bind(sounds), {
        decoderConfig: audioConfig,
      }),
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

  /** Waits while the buffer holds AHEAD seconds past the playhead. */
  private room(timestamp: number, signal: AbortSignal) {
    const { element } = this
    if (timestamp <= element.currentTime + AHEAD) return
    return new Promise<void>((resolve) => {
      const stop = new AbortController()
      const check = () => {
        if (signal.aborted || timestamp <= element.currentTime + AHEAD) {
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
      throw new EmbeddedSwitchError('memory')
    }
  }

  stop() {
    this.stopped.abort()
    this.run?.abort()
    this.failed = undefined
  }
}
