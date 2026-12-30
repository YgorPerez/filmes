import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { inspectAudio, writeAudioLibrary } from '../lab-audio/index.ts'
import {
  installLibrary,
  verifyLibrary,
  type LibraryManifest,
} from '../lab-library/index.ts'
import { generateVideoPack, videoTimeline } from '../lab-video/index.ts'
import { imageQualityReference } from '../playback-image-quality.ts'

export const profile = { height: 1080, fps: 25, hdr: false } as const
export const controls = ['clean', 'impaired'] as const
export type Control = (typeof controls)[number]
export const cache = resolve(
  process.env.FILMES_LAB_LIBRARY ??
    join(homedir(), '.cache', 'filmes', 'lab-library'),
)
const pointer = join(cache, 'finder-controls-v1.json')
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')

function ffmpeg(args: string[], input?: Uint8Array) {
  return execFileSync(
    'ffmpeg',
    ['-v', 'error', '-cpucount', '1', '-threads', '1', ...args],
    {
      input,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 8_000_000,
      timeout: 30000,
    },
  )
}

// Keep the counters intact and place the sRGB chart below them.
function compose(root: string, path: string, control: Control) {
  const file = control + '.mp4'
  ffmpeg(
    [
      '-i',
      join(root, path),
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-s',
      '128x80',
      '-i',
      'pipe:0',
      '-filter_complex',
      '[0:v]scale=160:96:flags=neighbor,pad=160:176[film];[film][1:v]overlay=0:96',
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-crf',
      '10',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      'faststart',
      join(root, file),
    ],
    imageQualityReference().rgb,
  )
  const data = readFileSync(join(root, file))
  return {
    id: control,
    path: file,
    bytes: data.length,
    sha256: digest(data),
    license: 'AGPL-3.0-only',
    source: 'synthetic:finder-controls-v1',
  }
}

export function provision() {
  if (!existsSync(pointer)) {
    const root = join(tmpdir(), 'finder-controls-' + randomUUID())
    mkdirSync(root, { mode: 0o700 })
    const temp = pointer + '.' + randomUUID()
    try {
      const { entries } = generateVideoPack(root, [profile])
      if (entries.length !== 2) throw new Error('encoder-unavailable')
      const clips = controls.map((control, i) =>
        compose(root, entries[i].path, control),
      )
      const manifest: LibraryManifest = {
        version: 1,
        entries: [...entries, ...clips, ...writeAudioLibrary(root)],
      }
      installLibrary(manifest, root, cache)
      writeFileSync(temp, JSON.stringify(manifest))
      renameSync(temp, pointer)
    } finally {
      rmSync(temp, { force: true })
      rmSync(root, { recursive: true, force: true })
    }
  }
  const manifest: LibraryManifest = JSON.parse(readFileSync(pointer, 'utf8'))
  const root = verifyLibrary(manifest, cache)
  return { root, manifest }
}

export function audioControl(root: string, control: Control) {
  const parts = ['48000', control === 'clean' ? '44100' : '44100-impaired']
  return inspectAudio(
    parts.map((part) => {
      const wav = readFileSync(join(root, 'audio', 'audio-' + part + '.wav'))
      const bytes = wav.subarray(68)
      return {
        rate: wav.readUInt32LE(24),
        pcm: new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2),
        original: 'verified',
        ptBR: 'absent',
      }
    }),
  )
}

export function sourceFrames(control: Control) {
  const { root, manifest } = provision()
  const path = control + '.mp4'
  const file = join(root, path)
  const referenceSha256 = manifest.entries.find(
    (entry) => entry.path === path,
  )!.sha256
  const sourceSha256 = digest(readFileSync(file))
  const pixels = ffmpeg([
    '-i',
    file,
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    'pipe:1',
  ])
  const size = 160 * 176 * 4
  const plan = videoTimeline(profile, control)
  if (pixels.length !== size * plan.length) throw new Error('source-coverage')
  const frames = plan.map((_, i) => pixels.subarray(i * size, (i + 1) * size))
  return { file, referenceSha256, sourceSha256, frames }
}
