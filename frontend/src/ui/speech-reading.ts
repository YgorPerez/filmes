// The speech in the audio that plays, read in the browser (#2641, map
// #2567), for the subtitle sync by the audio when no Motor runs on the
// computer. Mediabunny reads a stretch of the file by ranges and decodes the
// audio track that plays (WebCodecs, or a WASM decoder for Dolby and DTS);
// the WebRTC voice activity detector, compiled to WASM (@echogarden/fvad-wasm),
// tells each 20 ms of it whether someone speaks. Only the spans leave the
// page, never the audio. The page loads this module only when a subtitle is
// synced by the audio.
//
// The spans follow the Motor's rules (packages/pc-service/speech.go): voiced
// frames less than 300 ms apart make one span, and a span under 200 ms is
// dropped.

import createVad, { type VadModule } from '@echogarden/fvad-wasm'
import wasm from '@echogarden/fvad-wasm/fvad.wasm?url'
import {
  ALL_FORMATS,
  AudioSampleSink,
  BufferSource,
  Input,
  UrlSource,
  type AudioSample,
  type InputAudioTrack,
} from 'mediabunny'
import type { SpeechReader } from '@filmes/finder/web-player'
import type {
  ConversionFailure,
  ConvertedFile,
} from '@filmes/finder/converted-file'
import { neutralLink, readsLink } from '@filmes/finder/extension'
import { filmFrom } from './converted-stream'
import { loadDecoder } from './embedded-audio-convert'

/** The detector's rate and frame: 20 ms at 16 kHz. */
const RATE = 16_000
const FRAME_MS = 20
const FRAME = (RATE * FRAME_MS) / 1000
/** Mode 3, the strictest: film audio has music and effects under it. */
const MODE = 3
/** Frames of silence that end a span (300 ms), and the shortest span. */
const GAP = 15
const SHORTEST = 10
/** The most the reader holds of the file. */
const CACHE_BYTES = 8 * 1024 * 1024

let module: Promise<VadModule> | undefined

/** The WASM detector, loaded once per page; a failed load is tried again. */
function detector() {
  module ??= createVad({ locateFile: () => wasm }).catch((error: unknown) => {
    module = undefined
    throw error
  })
  return module
}

/** Turns mono samples at 16 kHz, fed in pieces, into speech spans in ms
 * from `origin`. */
class Spans {
  readonly spans: number[][] = []
  private readonly handle: number
  private readonly pointer: number
  private filled = 0
  private index = 0
  private start = 0
  private last = 0
  private inside = false
  private done = false

  constructor(
    private readonly vad: VadModule,
    private readonly origin: number,
  ) {
    this.handle = vad._fvad_new()
    vad._fvad_set_mode(this.handle, MODE)
    vad._fvad_set_sample_rate(this.handle, RATE)
    this.pointer = vad._malloc(FRAME * 2)
  }

  push(value: number) {
    const at = (this.pointer >> 1) + this.filled
    this.vad.HEAP16[at] = Math.max(-32768, Math.min(32767, value * 32767))
    if (++this.filled < FRAME) return
    this.filled = 0
    const voiced = this.vad._fvad_process(this.handle, this.pointer, FRAME)
    if (voiced === 1) {
      if (!this.inside) {
        this.start = this.index
        this.inside = true
      }
      this.last = this.index
    } else if (this.inside && this.index - this.last >= GAP) this.end()
    this.index++
  }

  private end() {
    this.inside = false
    if (this.last - this.start + 1 < SHORTEST) return
    const at = (frame: number) => Math.round(this.origin + frame * FRAME_MS)
    this.spans.push([at(this.start), at(this.last + 1)])
  }

  /** The spans, once; it frees the detector. */
  finish() {
    if (this.done) return this.spans
    this.done = true
    if (this.inside) this.end()
    this.vad._free(this.pointer)
    this.vad._fvad_free(this.handle)
    return this.spans
  }
}

/** The channels the dialogue is on, as the app hears it (SpeechSpans.kt,
 * #2658): with three or more, the centre, where films mix it, since the mean
 * of a 5.1 mix leaves it 1/6 beside the music, the effects and the LFE; quad
 * has no centre, so its front pair; mono and stereo, whole. The browser's
 * decoders and the AC-3 one give every codec in one order, the centre third
 * (FL FR FC LFE ...), whatever the codec's own is. */
function dialogueChannels(channels: number) {
  if (channels === 1) return [0]
  return channels === 2 || channels === 4 ? [0, 1] : [2]
}

/** Mixes the dialogue's channels and moves the rate to 16 kHz by linear interpolation,
 * across the samples of one read. */
class Resampler {
  /** The next output's place among the input samples so far. */
  private position = 0
  private consumed = 0
  private previous = 0

  constructor(private readonly output: (value: number) => void) {}

  feed(sample: AudioSample) {
    const frames = sample.numberOfFrames
    const mono = new Float32Array(frames)
    const plane = new Float32Array(frames)
    const channels = dialogueChannels(sample.numberOfChannels)
    for (const channel of channels) {
      sample.copyTo(plane, { planeIndex: channel, format: 'f32-planar' })
      for (let i = 0; i < frames; i++) mono[i]! += plane[i]!
    }
    const scale = 1 / channels.length
    const step = sample.sampleRate / RATE
    const end = this.consumed + frames - 1
    const at = (i: number) =>
      i < this.consumed ? this.previous : mono[i - this.consumed]!
    for (; this.position < end; this.position += step) {
      const low = Math.floor(this.position)
      const part = this.position - low
      this.output((at(low) * (1 - part) + at(low + 1) * part) * scale)
    }
    this.previous = mono[frames - 1] ?? 0
    this.consumed += frames
  }
}

/** The track `audio` names, as speech-sync.ts tells it. */
function playing(
  tracks: InputAudioTrack[],
  audio: Parameters<SpeechReader>[0]['audio'],
) {
  if (audio.id !== undefined) return tracks.find((t) => t.id === audio.id)
  return tracks[(audio.position ?? 1) - 1]
}

async function decodable(track: InputAudioTrack) {
  await loadDecoder(track)
  return track.canDecode()
}

type Request = Parameters<SpeechReader>[0]

/** Hears the samples of a stretch, from the first one's place in the film. */
class Listener {
  private spans?: Spans
  private resampler?: Resampler
  /** Until where in the film it heard, in s. */
  to = 0

  constructor(private readonly vad: VadModule) {}

  /** `at` is where the sample is in the film, in s. */
  hear(sample: AudioSample, at: number) {
    try {
      if (!this.resampler) {
        const spans = new Spans(this.vad, Math.max(0, at) * 1000)
        this.spans = spans
        this.resampler = new Resampler((value) => spans.push(value))
      }
      this.resampler.feed(sample)
      this.to = at + sample.duration
    } finally {
      sample.close()
    }
  }

  /** The spans; it frees the detector. */
  finish() {
    return this.spans?.finish() ?? []
  }
}

/** Pieces of the converted version that may bring nothing in a row, the time
 * each has, and the wait before the next. */
const EMPTY_PIECES = 3
const PIECE_MS = 45_000
const RETRY_MS = 2000

/** The samples of one piece, once it all came: its clock starts at 0. */
async function* pieceSamples(
  file: ConvertedFile,
  track: string,
  at: number,
  signal: AbortSignal,
  answer: ConversionFailure,
) {
  const boxes: BlobPart[] = []
  const patience = AbortSignal.any([signal, AbortSignal.timeout(PIECE_MS)])
  for await (const box of filmFrom(file, track, at, patience, answer))
    boxes.push(box)
  // The header alone has no sound.
  if (signal.aborted || boxes.length < 2) return
  const input = new Input({
    source: new BufferSource(await new Blob(boxes).arrayBuffer()),
    formats: ALL_FORMATS,
  })
  try {
    const audio = await input.getPrimaryAudioTrack()
    if (audio) yield* new AudioSampleSink(audio).samples()
  } finally {
    input.dispose()
  }
}

/** The speech of a Real-Debrid link, from its converted version, with the
 * track that plays: one piece after the other, each from where the last one
 * ended (#2936). */
async function readConverted(
  file: ConvertedFile,
  { audio, from, seconds, signal, converted }: Request,
) {
  const track = file.audio[(audio.id ?? audio.position ?? 1) - 1]
  if (!track) return { unreadable: true } as const
  const vad = await detector()
  const listener = new Listener(vad)
  const end = Math.min(from + seconds, file.duration)
  let at = Math.floor(from)
  /** Where the sound heard so far ends, in the film. */
  let reached = at
  try {
    for (let empty = 0; at < end && empty < EMPTY_PIECES;) {
      if (converted?.failures?.restricted(file.download)) break
      const answer: ConversionFailure = { stage: 'first_byte', answer: 'empty' }
      for await (const sample of pieceSamples(
        file,
        track.track,
        at,
        signal,
        answer,
      )) {
        const start = at + sample.timestamp
        // A piece starts at a whole second, a little before the last ended:
        // heard twice, it would move every span after it.
        if (start < reached - 0.01) {
          sample.close()
          continue
        }
        reached = start + sample.duration
        listener.hear(sample, start)
      }
      if (signal.aborted) throw new Error('Speech reading cancelled')
      if (answer.answer !== 'empty') {
        converted?.trouble?.('speech', answer)
        if (answer.answer === 'refused') {
          converted?.failures?.piece(file, track.track, at).fail(answer)
          break
        }
      }
      const next = Math.floor(reached)
      if (next > at) {
        empty = 0
        at = next
        continue
      }
      empty++
      await new Promise((resolve) => window.setTimeout(resolve, RETRY_MS))
    }
  } finally {
    listener.finish()
  }
  return reached > Math.floor(from)
    ? { speech: listener.finish(), to: listener.to }
    : ({ unreadable: true } as const)
}

export const readSpeech: SpeechReader = async (request) => {
  const { url, audio, signal, converted } = request
  if (!converted) return readFile(request)
  if (converted.failures?.restricted(converted.download))
    return { unreadable: true }
  if (readsLink(url)) {
    const position = audio.id ?? audio.position
    const read = await readFile({
      ...request,
      url: neutralLink(url),
      audio: { ...audio, id: undefined, position },
    })
    if (!('unreadable' in read)) return read
  }
  const file = await converted.about()
  if (signal.aborted) throw new Error('Speech reading cancelled')
  return file ? readConverted(file, request) : { unreadable: true }
}

const readFile: SpeechReader = async (request) => {
  const { url, audio, from, seconds, signal } = request
  const input = new Input({
    source: new UrlSource(url, {
      maxCacheSize: CACHE_BYTES,
      // A fetch that fails at once is CORS more often than the connection.
      getRetryDelay: (attempts) => (attempts < 2 ? 1 : null),
      handleUnhandledError: () => undefined,
    }),
    formats: ALL_FORMATS,
  })
  const dispose = () => input.dispose()
  signal.addEventListener('abort', dispose, { once: true })
  try {
    let track: InputAudioTrack | undefined
    try {
      track = playing(await input.getAudioTracks(), audio)
      if (!track || !(await decodable(track))) return { unreadable: true }
    } catch {
      if (signal.aborted) throw new Error('Speech reading cancelled')
      return { unreadable: true }
    }
    const listener = new Listener(await detector())
    try {
      const sink = new AudioSampleSink(track)
      for await (const sample of sink.samples(from, from + seconds)) {
        listener.hear(sample, sample.timestamp)
        if (signal.aborted) break
      }
    } finally {
      listener.finish()
    }
    if (signal.aborted) throw new Error('Speech reading cancelled')
    return { speech: listener.finish(), to: listener.to }
  } finally {
    signal.removeEventListener('abort', dispose)
    input.dispose()
  }
}
