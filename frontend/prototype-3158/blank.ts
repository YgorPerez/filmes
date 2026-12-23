// PROTOTYPE (#3158). Whether the WebAssembly decoder really decodes a stream:
// node blank.ts <annexb.hevc>... (compares the first frames with FFmpeg)
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const core = new URL('../../node_modules/.pnpm/@hevcjs+core@1.9.3/node_modules/@hevcjs/core/', import.meta.url)
const { HEVCDecoder } = await import(new URL('dist/decoder-entry.js', core).href)
// The package is ESM by name, its glue is not: run it as a script.
const glue = readFileSync(new URL('wasm/hevc-decode.js', core), 'utf8')
;(globalThis as any).HEVCDecoderModule = new Function('require', '__filename', '__dirname', glue + ';return HEVCDecoderModule')(createRequire(import.meta.url), '', '')
const wasm = decodeURIComponent(new URL('wasm/hevc-decode.wasm', core).pathname.slice(1))
for (const file of process.argv.slice(2)) {
  const decoder = await HEVCDecoder.create({ wasmBinaryUrl: wasm })
  const data = readFileSync(file)
  decoder.feed(data); const frames = [...decoder.drain(), ...decoder.flush()]
  const f = frames[0]
  if (!f) { console.log(file, 'no frames'); continue }
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '20', '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-'], { maxBuffer: 1 << 30, windowsHide: true })
  const truth = new Uint16Array(raw.buffer, raw.byteOffset, raw.length / 2)
  const size = f.width * f.height * 1.5
  console.log(file.split(/[\\/]/).at(-1), 'frames', frames.length, 'worst luma error of the first 20:', frames.slice(0, 20).map((x: any, i: number) => x.y.reduce((m: number, v: number, k: number) => Math.max(m, Math.abs(v - truth[i * size + k]!)), 0)).join(' '), '| level 0 everywhere:', f.y.every((v: number) => v === 0))
}
