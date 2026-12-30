// node frontend/scripts/motor-capture.ts <private observation directory>
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { analyze } from './motor-evidence.ts'

type Trial = Parameters<typeof analyze>[0]
type FileRef = { path: string }
type Manifest = Omit<Trial, 'audio' | 'frames'> & {
  frames: (FileRef & { atMs: number })[]
  audio: (FileRef & Omit<Trial['audio'][number], 'pcm'>)[]
}

function load(path: string) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(path)) throw new Error('invalid filename')
  const file = join(process.argv[2], path)
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.size > 64 * 1024 * 1024)
    throw new Error('invalid capture file')
  return readFileSync(file)
}

function readTrial() {
  const t: Manifest = JSON.parse(load('manifest.json').toString())
  const input = Buffer.concat(t.frames.map((f) => load(f.path)))
  const pixels = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'image2pipe',
      '-c:v',
      'png',
      '-i',
      'pipe:0',
      '-vf',
      'scale=160:90',
      '-pix_fmt',
      'gray',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    {
      input,
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  if (pixels.length !== 14400 * t.frames.length) throw new Error('frame count')
  return analyze({
    ...t,
    frames: t.frames.map(({ atMs }, i) => ({
      atMs,
      pixels: pixels.subarray(i * 14400, (i + 1) * 14400),
    })),
    audio: t.audio.map((b) => ({ ...b, pcm: load(b.path) })),
  })
}

try {
  const report = readTrial()
  console.log(JSON.stringify(report, null, 2))
  if (!report.passed) process.exitCode = 1
} catch (error) {
  console.error(
    'Motor capture read or decode failed',
    error instanceof Error ? error.name : 'unknown',
  )
  process.exitCode = 2
}
