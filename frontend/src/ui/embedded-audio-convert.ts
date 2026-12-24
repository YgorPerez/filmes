// A track the browser cannot play (#2572, map #2567): Brave has no AC-3 or
// E-AC-3 decoder, and no browser has DTS or TrueHD (#3128). Only when such a
// track plays does the page load its WASM decoder (FFmpeg's, LGPL-2.1+, in a
// worker of its own), and only when WebCodecs cannot decode it either. The
// samples go to the browser's own encoder, AAC or else Opus, whichever it
// encodes and Media Source Extensions play; the video is never touched.

import {
  AudioSampleSource,
  QUALITY_HIGH,
  canEncodeAudio,
  type AudioCodec,
  type InputAudioTrack,
} from 'mediabunny'

const ac3 = () => import('@mediabunny/ac3').then((m) => m.registerAc3Decoder())
const dts = () => import('@mediabunny/dts').then((m) => m.registerDtsDecoder())
const truehd = () =>
  import('@mediabunny/truehd').then((m) => m.registerTrueHdDecoder())

/** The codecs a browser may not play, each with what loads its decoder. */
const DECODERS = new Map<AudioCodec, () => Promise<void>>([
  ['ac3', ac3],
  ['eac3', ac3],
  ['dts', dts],
  ['truehd', truehd],
])

/** Each codec the device may encode to, with its MSE name, best first. */
const OUTPUTS: readonly (readonly [AudioCodec, string])[] = [
  ['aac', 'mp4a.40.2'],
  ['opus', 'opus'],
]

/** Opus encodes only at 48 kHz, and a film's sound is almost always that. */
const SAMPLE_RATE = 48_000

/** Whether the browser plays the track from fragmented MP4 as it is. Only
 * the codecs of `DECODERS` are ever converted. */
export async function playsNatively(track: InputAudioTrack) {
  if (!track.codec || !DECODERS.has(track.codec)) return true
  const codec = await track.getCodecParameterString()
  return !!codec && MediaSource.isTypeSupported(`audio/mp4; codecs="${codec}"`)
}

export type Encoder = {
  /** The MSE codec of the audio it writes. */
  codec: string
  /** A fresh encoder for one copy run. */
  source(): AudioSampleSource
}

const loaded = new Map<() => Promise<void>, Promise<void>>()

/** The track's WASM decoder, loaded once per page and only when WebCodecs
 * cannot decode the track. A failed load is tried again on the next switch. */
export async function loadDecoder(track: InputAudioTrack) {
  const load = track.codec && DECODERS.get(track.codec)
  if (!load || (await track.canDecode())) return
  const loading =
    loaded.get(load) ??
    load().catch((error: unknown) => {
      loaded.delete(load)
      throw error
    })
  loaded.set(load, loading)
  await loading
}

/** How this device writes a sound that MSE plays; undefined when it cannot. */
export async function encoder(channels: number): Promise<Encoder | undefined> {
  const numberOfChannels = Math.min(channels, 2)
  const options = {
    numberOfChannels,
    sampleRate: SAMPLE_RATE,
    quality: QUALITY_HIGH,
  }
  let output: readonly [AudioCodec, string] | undefined
  for (const candidate of OUTPUTS)
    if (
      MediaSource.isTypeSupported(`audio/mp4; codecs="${candidate[1]}"`) &&
      (await canEncodeAudio(candidate[0], options))
    ) {
      output = candidate
      break
    }
  if (!output) return undefined
  const [codec, mse] = output
  return {
    codec: mse,
    source: () =>
      new AudioSampleSource({
        codec,
        quality: QUALITY_HIGH,
        transform: { numberOfChannels, sampleRate: SAMPLE_RATE },
      }),
  }
}

/** How this device converts `track`, or undefined when it cannot: no
 * encoder, or no decoder. */
export async function conversion(track: InputAudioTrack) {
  const output = await encoder(track.numberOfChannels)
  if (!output) return undefined
  try {
    await loadDecoder(track)
  } catch {
    return undefined
  }
  return output
}
