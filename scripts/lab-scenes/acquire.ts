import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  cuts,
  originals,
  sceneManifest,
  selectScenes,
  verifyScene,
} from './index.ts'

async function download(file: string, original: typeof originals.speech) {
  const response = await fetch(original.source, {
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) throw new Error(`Scene download HTTP ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  verifyScene(data, original)
  writeFileSync(file, data)
}

async function acquire(root: string) {
  mkdirSync(root, { recursive: true })
  const staging = join(root, '.scenes-' + randomUUID())
  mkdirSync(staging)
  const output = join(staging, 'scenes')
  try {
    mkdirSync(output)
    for (const name of ['night', 'aurora'] as const) {
      await download(join(staging, name), originals[name])
    }
    await download(join(output, 'speech.mp3'), originals.speech)
    for (const { id, original, start } of cuts) {
      execFileSync(
        'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          '-ss',
          String(start),
          '-i',
          join(staging, original),
          '-map',
          '0:v:0',
          '-frames:v',
          '96',
          '-map_metadata',
          '-1',
          '-c',
          'copy',
          '-bitexact',
          join(output, `${id}.mp4`),
        ],
        { windowsHide: true },
      )
    }
    const verified = selectScenes(
      staging,
      sceneManifest.map(({ id }) => id),
    )
    renameSync(output, join(root, 'scenes'))
    return verified
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const root = process.argv[2]
  if (!root) throw new Error('Expected library directory')
  console.log(JSON.stringify(await acquire(root)))
}
