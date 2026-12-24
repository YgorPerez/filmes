// A picture the browser cannot decode (#2878): Chrome and Brave on Linux
// have no HEVC decoder. Only for such a file does the page load the WASM
// decoder of @hevcjs/mediabunny-plugin; the browser's own encoder writes the
// frames as H.264, which Media Source Extensions play. One decoder uses one
// thread and falls behind a 1080p film, so several work at once, each on its
// own stretch between two keyframes, and the packets leave in the film's
// order. Decoded frames are large and go straight to the encoder: a stretch
// waits its turn encoded, in a few megabytes.

import {
  EncodedPacket,
  EncodedPacketSink,
  VideoSampleSink,
  type InputVideoTrack,
  type VideoSample,
} from 'mediabunny'
import { convertsHdr } from '@filmes/finder/picture-conversion'
import { HdrPicture } from './hdr-picture'

/** The most lines converted: 2160p is four times the work of 1080p. */
const MAX_HEIGHT = 1088
/** The most stretches converted at once. */
const MAX_LANES = 6
/** Frames waiting for an encoder: each holds up to 6 MB. */
const ENCODE_QUEUE = 4
/** H.264 High, Main and Baseline at level 4, best first. */
const PROFILES = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']

export type PictureConversion = {
  /** The MSE codec of the picture it writes. */
  codec: string
  /** The converted packets from the keyframe at `from`; returning the
   * generator stops every decoder and encoder. */
  packets(from: number): AsyncGenerator<EncodedPacket, void>
  /** The H.264 decoder's config, once the first packet came. */
  config(): VideoDecoderConfig | undefined
}

let decoder: Promise<void> | undefined

/** The WASM decoder, loaded once per page. A failed load is tried again on
 * the next file. */
function loadDecoder() {
  decoder ??= import('@hevcjs/mediabunny-plugin')
    .then((plugin) => plugin.registerHevcDecoder())
    .catch((error: unknown) => {
      decoder = undefined
      throw error
    })
  return decoder
}

/** Some 8 Mb/s at 1080p: near the picture of a good HEVC file. */
const bitrateOf = (width: number, height: number) =>
  Math.max(1_500_000, Math.round(width * height * 4))

async function encoderFor(video: InputVideoTrack) {
  if (typeof VideoEncoder === 'undefined') return undefined
  const { codedWidth: width, codedHeight: height } = video
  for (const codec of PROFILES) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: bitrateOf(width, height),
      avc: { format: 'avc' },
    }
    if (!MediaSource.isTypeSupported(`video/mp4; codecs="${codec}"`)) continue
    const { supported } = await VideoEncoder.isConfigSupported(config)
    if (supported) return config
  }
  return undefined
}

/** How this device converts `video`, or undefined when it cannot: another
 * codec, too many lines, no encoder, or HDR where nothing brings its colours
 * to an ordinary screen (#3138). */
export async function pictureConversion(
  video: InputVideoTrack,
): Promise<PictureConversion | undefined> {
  if (video.codec !== 'hevc' || video.codedHeight > MAX_HEIGHT) return undefined
  const encoder = await encoderFor(video).catch(() => undefined)
  if (!encoder) return undefined
  let hdr: HdrPicture | undefined
  try {
    if (await video.hasHighDynamicRange()) {
      // TypeScript's transfers predate HDR.
      const transfer: string | null | undefined = (await video.getColorSpace())
        .transfer
      if (transfer !== 'pq' || !convertsHdr()) return undefined
      hdr = new HdrPicture(video.codedWidth, video.codedHeight)
    }
    await loadDecoder()
    if (!(await video.canDecode())) return undefined
  } catch {
    return undefined
  }
  let config: VideoDecoderConfig | undefined
  return {
    codec: encoder.codec,
    config: () => config,
    packets: (from) =>
      converted({ video, hdr }, from, encoder, (found) => (config ??= found)),
  }
}

/** The stretches converted at once: most of the threads, some left for the
 * page, the sound and the encoders. */
const lanes = () =>
  Math.min(
    MAX_LANES,
    Math.max(2, Math.floor((navigator.hardwareConcurrency || 4) * 0.75)),
  )

/** Each stretch of `video` from the keyframe at `from`: where it starts and
 * where the next one does. */
async function* stretches(video: InputVideoTrack, from: number) {
  const sink = new EncodedPacketSink(video)
  const metadataOnly = { metadataOnly: true }
  let key = await sink.getKeyPacket(from, metadataOnly)
  while (key) {
    const next = await sink.getNextKeyPacket(key, metadataOnly)
    yield { start: key.timestamp, end: next?.timestamp ?? Infinity }
    key = next
  }
}

/** The picture to convert, and what changes its colours when it is HDR. */
type Picture = { video: InputVideoTrack; hdr?: HdrPicture }

async function* converted(
  picture: Picture,
  from: number,
  encoder: VideoEncoderConfig,
  configured: (config: VideoDecoderConfig) => void,
): AsyncGenerator<EncodedPacket, void> {
  const stop = new AbortController()
  const queue: Lane[] = []
  const starts = stretches(picture.video, from)
  const count = lanes()
  let more = true
  /** The next stretch joins, while there is room for it. */
  const fill = async () => {
    while (more && queue.length < count) {
      const next = await starts.next()
      if (next.done) more = false
      else
        queue.push(
          new Lane(picture, next.value, encoder, configured, stop.signal),
        )
    }
  }
  try {
    // The first stretch goes out as it is converted, while the ones after
    // it are still being looked up.
    const first = await starts.next()
    if (first.done) return
    queue.push(new Lane(picture, first.value, encoder, configured, stop.signal))
    let filling = fill()
    filling.catch(() => undefined)
    for (;;) {
      const lane = queue[0]
      if (!lane) {
        await filling
        if (!queue.length) return
        continue
      }
      yield* lane.packets()
      await filling
      queue.shift()
      filling = fill()
      filling.catch(() => undefined)
    }
  } finally {
    stop.abort()
    await starts.return(undefined)
  }
}

/** One stretch, decoded and encoded as soon as it is made. */
class Lane {
  private readonly ready: EncodedPacket[] = []
  private done = false
  private failure?: unknown
  private wake?: () => void

  constructor(
    picture: Picture,
    stretch: { start: number; end: number },
    config: VideoEncoderConfig,
    configured: (config: VideoDecoderConfig) => void,
    signal: AbortSignal,
  ) {
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta?.decoderConfig) configured(meta.decoderConfig)
        this.ready.push(EncodedPacket.fromEncodedChunk(chunk))
        this.wake?.()
      },
      error: (error) => this.finish(error),
    })
    void this.run(picture, stretch, encoder, config, signal).then(
      () => this.finish(),
      (error: unknown) => this.finish(error),
    )
  }

  private async run(
    { video, hdr }: Picture,
    { start, end }: { start: number; end: number },
    encoder: VideoEncoder,
    config: VideoEncoderConfig,
    signal: AbortSignal,
  ) {
    const samples = new VideoSampleSink(video).samples(start, end)
    try {
      encoder.configure(config)
      let keyFrame = true
      for await (const sample of samples) {
        await encode(encoder, sample, keyFrame, hdr)
        keyFrame = false
        await roomIn(encoder, signal)
        if (signal.aborted || encoder.state === 'closed') return
      }
      await encoder.flush()
    } finally {
      if (encoder.state !== 'closed') encoder.close()
    }
  }

  private finish(error?: unknown) {
    this.failure ??= error
    this.done = true
    this.wake?.()
  }

  async *packets(): AsyncGenerator<EncodedPacket, void> {
    for (;;) {
      const packet = this.ready.shift()
      if (packet) yield packet
      else if (this.failure !== undefined) throw this.failure
      else if (this.done) return
      else await new Promise<void>((resolve) => (this.wake = resolve))
    }
  }
}

async function encode(
  encoder: VideoEncoder,
  sample: VideoSample,
  keyFrame: boolean,
  hdr: HdrPicture | undefined,
) {
  let frame = sample.toVideoFrame()
  sample.close()
  try {
    if (hdr) {
      const wide = frame
      frame = await hdr.ordinary(wide)
      wide.close()
    }
    // The player may have left while the colours changed.
    if (encoder.state === 'configured') encoder.encode(frame, { keyFrame })
  } finally {
    frame.close()
  }
}

/** Until the encoder takes another frame. */
function roomIn(encoder: VideoEncoder, signal: AbortSignal) {
  const room = () => signal.aborted || encoder.encodeQueueSize <= ENCODE_QUEUE
  return new Promise<void>((resolve) => {
    if (room()) return resolve()
    const stop = new AbortController()
    const check = () => {
      if (!room()) return
      stop.abort()
      resolve()
    }
    encoder.addEventListener('dequeue', check, { signal: stop.signal })
    signal.addEventListener('abort', check, { signal: stop.signal })
  })
}
