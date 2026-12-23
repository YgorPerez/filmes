// One decoder thread of a drawn picture (#3159): HEVC in WebAssembly, one
// stretch between two keyframes at a time (lane.ts).

import { HEVCDecoder, type HEVCFrame } from '@hevcjs/core/decoder'
// The package exports no path to its WebAssembly build (package.json has it).
import decoderModule from '#hevc/hevc-decode.js'
import wasmBinaryUrl from '#hevc/hevc-decode.wasm?url'
import type { Frame, FromLane, ToLane } from './messages'

const tell = (message: FromLane, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer })

/** Each level of `bits` bits as a half float from 0 to 1. A graphics card
 * filters those, and not integers. */
function halfFloats(bits: number) {
  return Uint16Array.from({ length: 1 << bits }, (_, level) => {
    if (!level) return 0
    const exponent = Math.floor(Math.log2(level))
    const fraction = (level / 2 ** exponent - 1) * 1024
    return ((exponent - bits + 15) << 10) | Math.floor(fraction)
  })
}

const tables = new Map<number, Uint16Array>()

function packed(decoded: HEVCFrame): Frame {
  const { y, cb, cr, bitDepth } = decoded
  let table = tables.get(bitDepth)
  if (!table) tables.set(bitDepth, (table = halfFloats(bitDepth)))
  const luma = new Uint16Array(y.length)
  for (let at = 0; at < y.length; at++) luma[at] = table[y[at]!]!
  const chroma = new Uint16Array(cb.length * 2)
  for (let at = 0; at < cb.length; at++) {
    chroma[at * 2] = table[cb[at]!]!
    chroma[at * 2 + 1] = table[cr[at]!]!
  }
  const { width, height, chromaWidth, chromaHeight } = decoded
  return { luma, chroma, width, height, chromaWidth, chromaHeight }
}

/** The packet's NAL units after start codes, as the decoder takes them. */
function annexB(data: Uint8Array, lengthSize: number) {
  if (!lengthSize) return data
  const units: Uint8Array[] = []
  for (let at = 0; at + lengthSize <= data.length;) {
    let size = 0
    for (let i = 0; i < lengthSize; i++) size = size * 256 + data[at + i]!
    at += lengthSize
    if (at + size > data.length) throw new Error('A NAL unit past its packet')
    units.push(data.subarray(at, at + size))
    at += size
  }
  const out = new Uint8Array(
    units.reduce((sum, unit) => sum + 4 + unit.length, 0),
  )
  let at = 0
  for (const unit of units) {
    out[at + 3] = 1
    out.set(unit, at + 4)
    at += 4 + unit.length
  }
  return out
}

let decoder: HEVCDecoder
let nalLengthSize = 0

const orders = (frames: HEVCFrame[]) =>
  frames.map((frame) => ({
    cvsId: frame.cvsId,
    poc: frame.poc,
    frame: packed(frame),
  }))

const buffers = (frames: ReturnType<typeof orders>) =>
  frames.flatMap(({ frame }) => [frame.luma.buffer, frame.chroma.buffer])

async function hear(message: ToLane) {
  if (message.type === 'open') {
    // Where the package looks for the build it was given.
    Object.assign(globalThis, { HEVCDecoderModule: decoderModule })
    decoder = await HEVCDecoder.create({ wasmBinaryUrl })
    nalLengthSize = message.nalLengthSize
    if (message.parameterSets) decoder.feed(message.parameterSets)
  } else if (message.type === 'decode') {
    decoder.feed(annexB(new Uint8Array(message.data), nalLengthSize))
    const suppressed = decoder.takeSuppressedPictures()
    const frames = orders(decoder.drain())
    tell({ type: 'decoded', frames, suppressed }, buffers(frames))
  } else {
    const frames = orders(decoder.flush())
    tell({ type: 'flushed', frames }, buffers(frames))
  }
}

let turn = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<ToLane>) => {
  turn = turn
    .then(() => hear(data))
    .catch((error: unknown) => {
      console.error('HEVC decoder', error)
      tell({ type: 'failed' })
    })
}
