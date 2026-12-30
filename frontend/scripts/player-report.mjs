import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, report } from './player-pilot.ts'

const [, , dir] = process.argv
const lines = (name) =>
  readFileSync(join(dir, name), 'utf8').trim().split('\n').filter(Boolean)
const pressure = lines('pressure').map((line) => line.split(',').map(Number))
const rows = lines('results').map((line) => ({ line, row: JSON.parse(line) }))
const paths = new Set(
  rows.filter(({ row }) => row.player).map(({ row }) => row.path),
)
const hashes = new Map(await Promise.all([...paths].map(identify)))

async function identify(path) {
  fixture(path)
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(join(dir, path)))
    hash.update(bytes)
  return [path, hash.digest('hex')]
}

function contention(index) {
  const samples = pressure.filter((sample) => sample[1] === index)
  if (!samples.length) return null
  return {
    samples: samples.length,
    meanBusy: Math.round(
      samples.reduce((sum, row) => sum + row[2], 0) / samples.length,
    ),
    maxBusy: Math.max(...samples.map((row) => row[2])),
    minAvailableMiB: Math.min(...samples.map((row) => row[3])),
    maxCpuPressure: Math.max(...samples.map((row) => row[4])),
    maxMemoryPressure: Math.max(...samples.map((row) => row[5])),
  }
}

let index = 0
for (const { line, row } of rows) {
  if (!row.player) {
    console.log(line)
    continue
  }
  const sha256 = hashes.get(row.path)
  const summary = report({ ...row, sha256 })
  console.log(
    JSON.stringify({
      player: row.player,
      path: row.path,
      phase: row.phase,
      sha256,
      ...summary,
      pressure: contention(index++),
      left: row.left,
      cleanup: row.cleanup,
      width: row.width,
      canvas: row.canvas,
      height: row.height,
      beforeSeek: row.beforeSeek,
      hz: row.hz,
      cues: row.cues,
      track: row.track,
      requests: row.requests,
      first: row.first,
      last: row.last,
      stalls: row.run.start === null ? null : row.run.stalls,
      duration: row.run.duration,
      workers: row.workers,
      captionFault: row.captionFault,
      support: row.support,
      ret: row.ret,
    }),
  )
}
