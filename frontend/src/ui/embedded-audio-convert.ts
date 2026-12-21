// A Dolby track the browser cannot play (#2572, map #2567): Brave has no
// AC-3 or E-AC-3 decoder. Only when the viewer picks such a track does the
// page load the WASM decoder of @mediabunny/ac3 (FFmpeg's, LGPL-2.1+, in a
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

const DOLBY = new Set<AudioCodec>(['ac3', 'eac3'])

/** Each codec the device may encode to, with its MSE name, best first. */
const OUTPUTS: readonly (readonly [AudioCodec, string])[] = [
  ['aac', 'mp4a.40.2'],
  ['opus', 'opus'],
]

/** Opus encodes only at 48 kHz, and AC-3 is almost always that. */
const SAMPLE_RATE = 48_000

/** Whether the browser plays the track from fragmented MP4 as it is. Only
 * Dolby tracks are ever converted. */
export async function playsNatively(track: InputAudioTrack) {
  if (!track.codec || !DOLBY.has(track.codec)) return true
  const codec = await track.getCodecParameterString()
  return !!codec && MediaSource.isTypeSupported(`audio/mp4; codecs="${codec}"`)
}

export type Conversion = {
  /** The MSE codec of the audio it writes. */
  codec: string
  /** A fresh encoder for one copy run. */
  source(): AudioSampleSource
}

let decoder: Promise<void> | undefined

/** The WASM decoder, loaded once per page and only when WebCodecs cannot
 * decode the track. A failed load is tried again on the next switch. */
export async function loadDecoder(track: InputAudioTrack) {
  if (await track.canDecode()) return
  decoder ??= import('@mediabunny/ac3').then(
    (extension) => extension.registerAc3Decoder(),
    (error: unknown) => {
      decoder = undefined
      throw error
    },
  )
  await decoder
}

/** How this device converts `track`, or undefined when it cannot: no
 * encoder whose output MSE plays, or no decoder. */
export async function conversion(
  track: InputAudioTrack,
): Promise<Conversion | undefined> {
  const numberOfChannels = Math.min(track.numberOfChannels, 2)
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
  try {
    await loadDecoder(track)
  } catch {
    return undefined
  }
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
