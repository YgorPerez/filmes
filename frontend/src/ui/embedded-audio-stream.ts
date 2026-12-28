// The file's other audio tracks, for a browser that hides them (#2570, map
// #2567). Mediabunny reads the container by ranges and copies the video and
// the chosen audio, packet for packet and with their timestamps, into
// fragmented MP4 that Media Source Extensions play. The whole file is never in memory: reads go through a bounded cache, the
// muxer waits while enough is ahead of the playhead (film-ahead.ts), what is
// BEHIND it is evicted, and a seek out of the buffer cancels the copy and
// starts another at the keyframe before it. A seek while reads fail opens
// the file again, so the copy starts there once the connection is back
// (#2609). The page loads this module only when the viewer opens the audio
// list of a file the browser cannot list, or to start a file the browser may
// not open (file-start.ts, #2764).
// A Dolby track the browser cannot play is decoded and encoded again on the
// device (embedded-audio-convert.ts, #2572). The video is copied, except an
// HEVC picture the browser cannot decode: converted to H.264
// (embedded-video-convert.ts, #2878) or, in HDR, drawn over the element, which
// then plays the sound alone (drawn-picture/, #3159). Dolby Vision without a
// base layer is drawn too, whatever the browser decodes (#3161).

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
import { audioRole } from '@filmes/finder/embedded-audio'
import {
  DOLBY_VISION,
  pictureFailed,
  pictureWay,
  type DolbyVision,
} from '@filmes/finder/picture-conversion'
import { secondsAhead, SHORT_AHEAD } from '@filmes/finder/playback-outcome'
import { FilmAhead, isFull } from './film-ahead'
import { dolbyVision, DrawnPicture, pictureFormat } from './drawn-picture/page'
import type { PictureFormat } from './drawn-picture/messages'
import {
  attach,
  covers,
  EmbeddedSwitchError,
  RestrictedFile,
  failureOf,
  playable,
  type EmbeddedFile,
  type Unread,
} from './embedded-file'
import {
  conversion,
  encoder,
  playsNatively,
  type Encoder,
} from './embedded-audio-convert'
import {
  pictureConversion,
  type PictureConversion,
} from './embedded-video-convert'

/** Seconds before the playhead kept for a short seek back. */
const BEHIND = 15
/** The most the reader holds of the file. */
const CACHE_BYTES = 16 * 1024 * 1024
/** The waits between reads of a file already read once, when the
 * connection drops: a second each for about 15 s, the player's stall
 * watch, so the stream goes on soon after the connection is back, as the
 * browser's own does for a direct file. */
const RECONNECT_SECONDS = Array.from({ length: 15 }, () => 1)
/** The start of a file, where what it says of its tracks usually is. */
const HEAD_BYTES = 256 * 1024
/** The most an MP4 says of its tracks. */
const MOOV_BYTES = 32 * 1024 * 1024
/** The parts of an MP4 passed over before the one with its tracks. */
const MP4_PARTS = 16
/** Seconds of silence written at a time after the sound's end. */
const SILENCE = 0.25
const SILENCE_RATE = 48_000

/** `moov`, the part of an MP4 that tells of its tracks. */
const MOOV = 0x6d6f6f76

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
  dts: 'DTS',
  truehd: 'TrueHD',
  opus: 'Opus',
  flac: 'FLAC',
  mp3: 'MP3',
  vorbis: 'Vorbis',
}

/** The file as the page reads it, by ranges. Before the first read, a
 * failed fetch may be CORS: it is not retried for long. After it, a failed
 * fetch is the connection (#2579). A reader stuck on reads that fail goes
 * on reading where they stopped once the connection is back; `renew` drops
 * them and opens the file again (#2609). */
class Reader {
  read = false
  /** A read failed, and nothing came since. */
  failing = false
  private readonly left = new AbortController()
  /** How the last read failed, when the host gave no bytes. */
  private refusal?: Unread
  input: Input

  constructor(
    private readonly url: string,
    readonly by: 'page' | 'proxy' | 'motor',
    /** Another reader takes over at the first refusal. */
    private readonly replaced = false,
  ) {
    this.input = this.open()
  }

  /** The host did not let this page read it: no CORS, or a refusal for want of
   * the headers its addon asks for. */
  get blocked() {
    const { origin, status } = this.refusal ?? {}
    return origin === 'unreachable' || status === 401 || status === 403
  }

  /** Why it gave no file: the host, or what the bytes are. */
  get why(): Unread {
    return this.refusal ?? { origin: 'format' }
  }

  /** A read as the browser makes it, and how the host refuses the page. */
  private async fetched(...asked: Parameters<typeof fetch>) {
    try {
      const response =
        this.by === 'motor'
          ? await fetch(asked[0], {
              ...asked[1],
              redirect: 'error',
              credentials: 'omit',
              referrerPolicy: 'no-referrer',
            })
          : await fetch(...asked)
      const { ok, status } = response
      if (this.refusal?.status !== 451)
        this.refusal = ok ? undefined : { origin: 'refused', status }
      return response
    } catch (error) {
      if (this.refusal?.status !== 451)
        this.refusal =
          error instanceof TypeError ? { origin: 'unreachable' } : undefined
      throw error
    }
  }

  private open(): Input {
    const input: Input = new Input({
      source: new UrlSource(this.url, {
        maxCacheSize: CACHE_BYTES,
        fetchFn: async (...args) => {
          const response = await this.fetched(...args)
          if (input === this.input) this.failing = false
          return response
        },
        getRetryDelay: (attempts, error) => {
          if (this.refusal?.status === 451) return null
          if (input === this.input && error instanceof TypeError)
            this.failing = true
          return this.read && error instanceof TypeError
            ? (RECONNECT_SECONDS[attempts - 1] ?? null)
            : this.firstAgain(attempts)
        },
        handleUnhandledError: () => undefined,
      }),
      formats: [MATROSKA, WEBM, MP4],
    })
    return input
  }

  /** The wait before what never read asks again, once, unless another reader
   * takes over. */
  private firstAgain(attempts: number) {
    return attempts > 1 || (this.replaced && this.blocked) ? null : 1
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

  /** Whether the file says it is in Dolby Vision, in the record a browser
   * looks for: `dvcC` or `dvvC`, by either container's name for it. */
  async tellsDolbyVision() {
    const says = (bytes?: Uint8Array) =>
      /dv[cv]C/.test(new TextDecoder('latin1').decode(bytes))
    if (says(await this.bytes(0, HEAD_BYTES))) return true
    return (await this.input.getFormat()) === MP4 && says(await this.moov())
  }

  /** What an MP4 says of its tracks: after the film in many. */
  private async moov() {
    let from = 0
    for (let parts = 0; parts < MP4_PARTS; parts++) {
      const header = await this.bytes(from, 16)
      if (header?.length !== 16) return undefined
      const view = new DataView(header.buffer)
      const short = view.getUint32(0)
      const size = short === 1 ? Number(view.getBigUint64(8)) : short
      if (view.getUint32(4) === MOOV)
        return this.bytes(from, Math.min(size || MOOV_BYTES, MOOV_BYTES))
      // The last one may leave its size out.
      if (size < 8) return undefined
      from += size
    }
    return undefined
  }

  /** `size` bytes of the file, or fewer at its end; undefined from a server
   * that would send all of it. */
  private async bytes(from: number, size: number) {
    const headers = { range: `bytes=${from}-${from + size - 1}` }
    const answer = await this.fetched(this.url, {
      headers,
      signal: this.left.signal,
    })
    if (answer.status === 206) return new Uint8Array(await answer.arrayBuffer())
    await answer.body?.cancel()
    return undefined
  }

  dispose() {
    this.left.abort()
    this.input.dispose()
  }
}

/** Whether the browser plays Dolby Vision without a base layer by itself: it
 * takes a file that does not say so for ordinary HEVC. */
const decodesDolbyVision = async (reader: Reader) =>
  MediaSource.isTypeSupported(`video/mp4; codecs="${DOLBY_VISION}"`) &&
  (await reader.tellsDolbyVision())

/** What the picture is, and whether the browser shows it from the file. */
async function pictureOf(reader: Reader, video: InputVideoTrack) {
  const [decoded, dolby] = await Promise.all([
    playsPicture(video),
    dolbyVision(video),
  ])
  if (dolby === undefined || dolby === 'base')
    return { dolby, plays: decoded, wrong: false }
  const plays = await decodesDolbyVision(reader)
  return { dolby, plays, wrong: !plays }
}

/** How long the file says it is: finding its last packet takes a read of its
 * end, a wait before the film starts (#3116). MSE corrects a wrong one as the
 * film comes. */
const duration = async (input: Input) =>
  (await input.getDurationFromMetadata()) ?? input.computeDuration()

/** Reads the file's tracks; undefined when it has no video or no audio, or
 * cannot be read from this page (CORS, no ranges, another format). What its
 * host does not let the page read comes from `proxy`, when there is one
 * (#3619), and `unread` hears why that gave nothing. */
export async function openFile(
  url: string,
  proxy?: string,
  unread?: (why: Unread) => void,
  signal?: AbortSignal,
): Promise<EmbeddedFile | undefined> {
  const direct = new Reader(url, 'page', proxy !== undefined)
  const file = await probe(direct, signal)
  if (file || proxy === undefined || !direct.blocked) return file
  return openProxy(proxy, unread, signal)
}

export async function openProxy(
  proxy: string,
  unread?: (why: Unread) => void,
  signal?: AbortSignal,
) {
  const finder = new Reader(proxy, 'proxy')
  const read = await probe(finder, signal)
  if (!read) unread?.(finder.why)
  return read
}

/** A single bounded look at the original before spending a conversion.
 * Keep the host refusal for a later, authorized proxy read. */
export async function originalFile(
  url: string,
  signal: AbortSignal,
  by: 'page' | 'motor' = 'page',
) {
  const reader = new Reader(url, by, true)
  const file = await probe(reader, signal)
  return { file, blocked: reader.blocked, why: reader.why }
}

async function probe(reader: Reader, signal?: AbortSignal) {
  if (signal?.aborted) {
    reader.dispose()
    return
  }
  const stop = () => reader.dispose()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const file = await readTracks(reader)
    if (reader.why.status === 451) {
      file?.dispose()
      throw new RestrictedFile()
    }
    return file
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}

async function readTracks(reader: Reader): Promise<EmbeddedFile | undefined> {
  try {
    const { video, audio } = await reader.tracks()
    reader.read = true
    if (!video || !audio.length) {
      reader.dispose()
      return undefined
    }
    // Together: each may wait on a read of its own (#3116).
    const [converts, picture, length] = await Promise.all([
      Promise.all(audio.map(async (track) => !(await playsNatively(track)))),
      pictureOf(reader, video),
      duration(reader.input),
    ])
    const chosen = async (id: number): Promise<Chosen> => {
      // The reader may have opened the file again since.
      const current = await reader.tracks()
      const index = current.audio.findIndex((track) => track.id === id)
      if (index < 0 || !current.video) throw new EmbeddedSwitchError('format')
      return {
        video: current.video,
        audio: current.audio[index]!,
        convert: converts[index]!,
        dolby: picture.dolby,
      }
    }
    return {
      reader: reader.by,
      duration: length,
      pictureConverts: !picture.plays,
      wrongColours: picture.wrong,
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
        const stream = await begin(element, reader, await chosen(id), length)
        try {
          stream.seek(time)
          await stream.ready(time)
        } catch (error) {
          stream.stop()
          throw failureOf(error, 'format')
        }
        stream.lost = (error) => lost?.(error.reason, error.converter)
        return stream
      },
      start: async (element, id, time, lost) => {
        const stream = await begin(element, reader, await chosen(id), length)
        stream.lost = (error) => lost(error.reason, error.converter)
        stream.seek(time)
        return stream
      },
      dispose: () => reader.dispose(),
    }
  } catch {
    // The reader keeps why (`Reader.why`), for `openFile` to tell.
    reader.dispose()
    return undefined
  }
}

/** The video and the audio a stream writes; `conversion` is there when the
 * audio is decoded and encoded again, and `pictures`, when the video is;
 * `drawn`, when the page draws the video and the stream has the audio alone. */
type Pair = {
  video: InputVideoTrack
  audio: InputAudioTrack
  conversion?: Encoder
  /** The MSE codec of the picture, unless it is drawn. */
  picture?: string
  pictures?: PictureConversion
  drawn?: PictureFormat
}

/** The tracks to play, and what the page learned of them. */
type Chosen = {
  video: InputVideoTrack
  audio: InputAudioTrack
  /** The browser cannot play the audio. */
  convert: boolean
  dolby?: DolbyVision
}

/** The pair, with how to convert its audio when the browser cannot play it.
 * The video goes first: when MSE refuses it, no decoder is loaded and the
 * player can look for another source. */
async function prepare({ video, audio, convert, dolby }: Chosen) {
  const { codec: picture, pictures, drawn } = await picturePlay(video, dolby)
  const converted = convert ? await convertedAudio(audio) : undefined
  const pair = { video, audio, conversion: converted, picture, pictures, drawn }
  const type = await typeOf(pair)
  if (!type || !MediaSource.isTypeSupported(type))
    throw new EmbeddedSwitchError('format')
  return { type, pair }
}

/** What MSE calls the stream of the pair. */
async function typeOf({ audio, conversion, picture, drawn }: Pair) {
  const sound = conversion?.codec ?? (await audio.getCodecParameterString())
  if (!sound) return undefined
  return drawn
    ? `audio/mp4; codecs="${sound}"`
    : `video/mp4; codecs="${picture}, ${sound}"`
}

/** Whether MSE takes the video alone, as it is. */
async function playsPicture(video: InputVideoTrack) {
  const codec = await video.getCodecParameterString()
  return !!codec && MediaSource.isTypeSupported(`video/mp4; codecs="${codec}"`)
}

/** The codec MSE gets for the video, the file's own or what the page converts
 * it to; or how the page draws it. */
async function picturePlay(
  video: InputVideoTrack,
  dolby: DolbyVision | undefined,
): Promise<Pick<Pair, 'pictures' | 'drawn'> & { codec?: string }> {
  const [decoded, hdr, { transfer }] = await Promise.all([
    playsPicture(video),
    video.hasHighDynamicRange(),
    video.getColorSpace(),
  ])
  const plan = pictureWay({
    codec: video.codec,
    decoded,
    height: video.codedHeight,
    rotation: video.rotation,
    hdr,
    transfer,
    dolbyVision: dolby,
  })
  if (plan?.way === 'copied')
    return { codec: (await video.getCodecParameterString())! }
  if (plan?.way === 'drawn')
    return { drawn: await pictureFormat(video, plan.transfer) }
  const pictures = plan && (await pictureConversion(video))
  if (!pictures) throw new EmbeddedSwitchError('video')
  return { codec: pictures.codec, pictures }
}

/** The pair past the end of its sound: the silence goes through an encoder,
 * whatever the sound was in. */
async function silenced(pair: Pair): Promise<Pair> {
  const conversion =
    pair.conversion ?? (await encoder(pair.audio.numberOfChannels))
  if (!conversion) throw new EmbeddedSwitchError('format')
  return { ...pair, conversion }
}

/** How to convert `audio`, or the switch fails as `conversion`. */
async function convertedAudio(audio: InputAudioTrack) {
  const converted = await conversion(audio)
  if (!converted) throw new EmbeddedSwitchError('conversion')
  return converted
}

/** A stream of `tracks` attached to `element`, before its first copy. */
async function begin(
  element: HTMLVideoElement,
  reader: Reader,
  tracks: Chosen,
  duration: number,
) {
  const { type, pair } = await prepare(tracks)
  const media = new MediaSource()
  const stream = new Stream(element, media, reader, pair)
  try {
    await attach(element, media)
    media.duration = duration
    stream.open(media.addSourceBuffer(type), type)
    // Nobody sees the element a switch of audio is tried on.
    if (pair.drawn && element.isConnected) stream.draw(pair.drawn)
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
    start: key.timestamp,
    pictures: pair.pictures?.packets(key.timestamp) ?? videoSink.packets(key),
    sounds: pair.conversion
      ? decoded(pair.audio, key.timestamp)
      : await copied(pair.audio, key.timestamp),
  }
}

type Next = IteratorResult<Sound, unknown>

const soundLeft = (
  sound: Next | undefined,
): sound is IteratorYieldResult<Sound> => sound !== undefined && !sound.done

/** Whether the next picture goes before the next sound. */
function pictureFirst(
  picture: IteratorResult<EncodedPacket, unknown>,
  sound: Next | undefined,
): picture is IteratorYieldResult<EncodedPacket> {
  if (picture.done) return false
  return !soundLeft(sound) || picture.value.timestamp <= sound.value.timestamp
}

type Item =
  | { kind: 'video'; item: EncodedPacket }
  | { kind: 'audio'; item: Sound }
  | { kind: 'silence'; item: AudioSample }

const silence = (timestamp: number) =>
  new AudioSample({
    format: 'f32',
    sampleRate: SILENCE_RATE,
    numberOfChannels: 1,
    timestamp,
    data: new Float32Array(SILENCE * SILENCE_RATE),
  })

/** Silence from `heard` to `until`; returns where it ends. */
function* silences(heard: number, until: number): Generator<Item, number> {
  for (; heard < until; heard += SILENCE)
    yield { kind: 'silence', item: silence(heard) }
  return heard
}

/** Both tracks in one run, by time, from the keyframe at or before `from`.
 * `pictured` hears that the pictures ended: the sound may go on. */
async function* interleave(
  pair: Pair,
  from: number,
  pictured: () => void,
): AsyncGenerator<Item> {
  const run = await runs(pair, from)
  if (!run) return
  const { pictures, sounds } = run
  try {
    let picture = await pictures.next()
    let sound = await sounds?.next()
    /** Where the sound written so far ends. */
    let heard = run.start
    while (!picture.done || soundLeft(sound)) {
      if (pictureFirst(picture, sound)) {
        // A drawn picture has no clock but the sound.
        const { timestamp, duration } = picture.value
        if (pair.drawn && !soundLeft(sound))
          heard = yield* silences(heard, timestamp + duration)
        yield { kind: 'video', item: picture.value }
        picture = await pictures.next()
        if (picture.done) pictured()
      } else if (soundLeft(sound)) {
        heard = Math.max(heard, sound.value.timestamp + sound.value.duration)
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

/** The picture's track in `output`: the file's packets, or the converted
 * ones. */
async function copiedTrack({ video, pictures }: Pair, output: Output) {
  const track = new EncodedVideoPacketSource(pictures ? 'avc' : video.codec!)
  output.addVideoTrack(track)
  const config = await video.getDecoderConfig()
  if (!config) throw new EmbeddedSwitchError('format')
  return withFirstMeta(track.add.bind(track), () => ({
    decoderConfig: pictures?.config() ?? config,
  }))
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

  constructor(private readonly ahead: FilmAhead) {}

  /** A picture at `timestamp` was made; throws once they come too slowly. */
  made(timestamp: number) {
    const now = performance.now()
    if (this.since === undefined) {
      this.since = now
      this.from = timestamp
      this.rest = this.ahead.waited
    }
    const worked = now - this.since - (this.ahead.waited - this.rest)
    if (worked < PACE_MS) return
    if ((timestamp - this.from) * 1000 < worked)
      throw new EmbeddedSwitchError('slow')
    // Judged again from here: a device may slow down later.
    this.since = now
    this.from = timestamp
    this.rest = this.ahead.waited
  }
}

class Stream {
  private buffer?: SourceBuffer
  /** What the buffer takes now. */
  private type?: string
  private run?: AbortController
  /** Where the copy in flight started, and the latest time it reached. */
  private from = 0
  private reached = 0
  /** The first picture of the copy in flight. */
  private first = 0
  private drawing?: DrawnPicture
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
  private readonly ahead: FilmAhead

  constructor(
    private readonly element: HTMLVideoElement,
    private readonly media: MediaSource,
    private readonly reader: Reader,
    private readonly pair: Pair,
  ) {
    this.current = pair
    this.ahead = new FilmAhead(
      element,
      () => this.playhead(),
      // The page itself holds a drawn picture, in memory no browser limits.
      pair.drawn ? () => SHORT_AHEAD : secondsAhead,
      this.stopped.signal,
    )
  }

  open(buffer: SourceBuffer, type: string) {
    this.buffer = buffer
    this.type = type
    buffer.mode = 'segments'
    const { signal } = this.stopped
    this.element.addEventListener('seeking', () => this.followSeek(), {
      signal,
    })
  }

  /** Draws the picture over the element, which gets the sound alone. */
  draw(format: PictureFormat) {
    this.drawing = new DrawnPicture(this.element, format, (reason) => {
      this.run?.abort()
      this.fail(new EmbeddedSwitchError(reason))
    })
  }

  private fail(failure: EmbeddedSwitchError) {
    pictureFailed(failure.reason)
    this.failure = failure
    if (this.lost) this.lost(failure)
    else this.failed?.(failure)
  }

  /** Resolves once the element can play at `time`; rejects on a failure. */
  ready(time: number) {
    return playable(this.element, time, (failed) => {
      this.failed = failed
      return this.failure
    })
  }

  /** Whether both tracks are at hand at `time`: the element knows nothing of
   * a drawn picture, whose packets are the ones of the copy in flight. The
   * browser waits for good at a place just before its buffer, and no copy in
   * flight goes back for it. */
  private covers(time: number) {
    if (this.drawing && (time < this.first || time > this.reached)) return false
    return covers(this.element, time, 0)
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
    else this.drawing?.seek(time)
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
    this.first = time
    this.drawing?.reset()
    this.drawing?.seek(time)
    const buffer = this.buffer
    try {
      if (buffer && this.media.readyState === 'open') buffer.abort()
    } catch {
      // A removal in progress: the new copy waits for it (`update`).
    }
    void this.copy(time, run.signal).catch((error: unknown) => {
      if (run.signal.aborted) return
      this.fail(
        this.reader.why.status === 451
          ? new RestrictedFile()
          : (this.refused ?? failureOf(error, 'connection')),
      )
    })
  }

  private async copy(from: number, signal: AbortSignal) {
    const pair = await this.current
    if (signal.aborted) return
    let remux = await this.remux(pair, signal)
    let silent = false
    /** After the film's own sound, a new MP4 carries the silence. */
    const hush = async () => {
      if (silent) return
      silent = true
      await remux.finalize()
      remux = await this.remux(await silenced(pair), signal)
    }
    // Its last frames come out only then.
    const pictured = () => {
      if (!signal.aborted) this.drawing?.end()
    }
    const pace = pair.pictures && new Pace(this.ahead)
    for await (const { kind, item } of interleave(pair, from, pictured)) {
      if (kind === 'video') pace?.made(item.timestamp)
      await this.ahead.room(item.timestamp, signal)
      if (signal.aborted) {
        release(item)
        return
      }
      this.reached = Math.max(this.reached, item.timestamp)
      if (kind === 'silence') await hush()
      if (kind === 'video') await remux.video(item)
      else await remux.audio(item)
    }
    if (signal.aborted) return
    await remux.finalize()
    await this.end(signal)
  }

  /** The fragmented MP4 the copy writes into the buffer; `signal` cancels it. */
  private async remux(pair: Pair, signal: AbortSignal) {
    const type = await typeOf(pair)
    const target = new AppendOnlyStreamTarget(
      new WritableStream<Uint8Array>({
        write: async (chunk) => {
          await this.take(type!, signal)
          await this.append(chunk, signal)
        },
      }),
    )
    const output = new Output({
      format: new Mp4OutputFormat({
        fastStart: 'fragmented',
        // The film starts with the first fragment: sound alone takes little.
        minimumFragmentDuration: pair.drawn ? 0.5 : 1,
      }),
      target,
    })
    const { audio, conversion } = pair
    const pictures = pair.drawn ? this.drawnTrack() : copiedTrack(pair, output)
    const sounds: AudioSource =
      conversion?.source() ?? new EncodedAudioPacketSource(audio.codec!)
    output.addAudioTrack(sounds)
    const cancel = () => void output.cancel().catch(() => undefined)
    signal.addEventListener('abort', cancel, { once: true })
    await output.start()
    const [addPicture, audioConfig] = await Promise.all([
      pictures,
      conversion ? null : audio.getDecoderConfig(),
    ])
    if (!conversion && !audioConfig) throw new EmbeddedSwitchError('format')
    return {
      video: addPicture,
      audio: soundAdder(sounds, audioConfig),
      finalize: async () => {
        await output.finalize()
        signal.removeEventListener('abort', cancel)
      },
    }
  }

  /** The packets of a drawn picture go to who draws it, if anybody does. */
  private drawnTrack() {
    let first = true
    return (packet: EncodedPacket) => {
      if (first) this.first = Math.min(this.first, packet.timestamp)
      first = false
      this.drawing?.packet(packet)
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

  /** The buffer takes `type` from here on. */
  private async take(type: string, signal: AbortSignal) {
    if (type === this.type) return
    await this.idle()
    if (signal.aborted || this.stopped.signal.aborted) return
    this.buffer?.changeType(type)
    this.type = type
  }

  /** What is BEHIND seconds before the playhead goes first. */
  private async evict(signal: AbortSignal) {
    const ranges = this.buffer?.buffered
    const until = this.element.currentTime - BEHIND
    if (!ranges?.length || ranges.start(0) >= until) return
    await this.update((buffer) => buffer.remove(0, until), signal)
    // The buffer may keep a little from before `until`.
    this.drawing?.evict(until - 1)
  }

  private async append(chunk: Uint8Array, signal: AbortSignal) {
    for (;;) {
      await this.evict(signal)
      try {
        return await this.update(
          (buffer) =>
            // Mediabunny writes into plain ArrayBuffers, never shared ones.
            buffer.appendBuffer(chunk as Uint8Array<ArrayBuffer>),
          signal,
        )
      } catch (error) {
        if (!isFull(error)) throw error
        if (await this.ahead.full(signal)) continue
        // The browser's buffer is full with hardly any film in it.
        this.refused = new EmbeddedSwitchError('memory')
        throw this.refused
      }
    }
  }

  stop() {
    this.stopped.abort()
    this.run?.abort()
    this.drawing?.stop()
    this.failed = undefined
  }
}
