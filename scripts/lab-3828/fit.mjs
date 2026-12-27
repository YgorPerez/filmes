// node fit.mjs <dump> <out.json> [half]: one weight at a time, by the Lugar of the fit users, without TMDB. #3828.
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from 'node:worker_threads'
import { compile, fastPlace } from './fast.mjs'
import { change, load, readBin, START } from './score.mjs'

os.setPriority(os.constants.priority.PRIORITY_LOW)
const THREADS = 8
if (!isMainThread) {
  const { path, part, half, buffer } = workerData
  const data = load(
    path,
    buffer,
    (i) =>
      (half === undefined || i % 2 === half) &&
      Math.floor(i / 2) % THREADS === part,
  )
  const mine = data.people
    .filter((p) => p.targets.length > 0)
    .map((p) => [p.index, compile(data, p)])
  parentPort.on('message', (w) => {
    parentPort.postMessage(mine.map(([i, c]) => [i, fastPlace(c, w)]))
  })
  parentPort.postMessage(mine.length)
} else {
  const [, , path, out, halfText] = process.argv
  const half = halfText === undefined ? undefined : Number(halfText)
  const buffer = readBin(path)
  const workers = Array.from(
    { length: THREADS },
    (_, part) =>
      new Worker(new URL(import.meta.url), {
        workerData: { path, part, half, buffer },
      }),
  )
  const once = (w) =>
    new Promise((ok, no) => {
      const fail = (error) => no(error)
      w.once('error', fail)
      w.once('message', (value) => {
        w.off('error', fail)
        ok(value)
      })
    })
  await Promise.all(workers.map(once))
  const score = async (w) => {
    const parts = workers.map((worker) => {
      const answer = once(worker)
      worker.postMessage(w)
      return answer
    })
    return new Map((await Promise.all(parts)).flat())
  }
  const valid = (w) =>
    w.p0 <= w.p20 &&
    w.p0 >= -1 &&
    w.p20 <= 0 &&
    w.p70 >= 0 &&
    w.p70 <= w.p90 &&
    w.p90 <= 1 &&
    w.liftFull > 1.2 &&
    [
      'seriesSeed',
      'seriesNode',
      'castSeed',
      'castNode',
      'supporting',
      'otherGenre',
      'neighbor',
      'taste',
    ].every((k) => w[k] >= 0 && w[k] <= 1)
  const STEPS = [0, 0.5, 0.7, 0.85, 1.18, 1.43, 2]
  const LIMITED = new Set([
    'p0',
    'p20',
    'p70',
    'p90',
    'seriesSeed',
    'seriesNode',
    'castSeed',
    'castNode',
    'supporting',
    'otherGenre',
    'neighbor',
    'taste',
  ])
  const options = (w, key) => {
    const values = STEPS.map((step) => {
      if (key === 'liftFull') return 1 + (w.liftFull - 1) * step
      const value = w[key] * step
      return LIMITED.has(key) ? Math.max(-1, Math.min(1, value)) : value
    })
    // A weight at 0 may come back.
    if (w[key] === 0)
      values.push(key.startsWith('p') && START[key] < 0 ? -0.1 : 0.1)
    return [...new Set(values)]
      .filter((v) => v !== w[key] && (key !== 'spreadZero' || v > 0))
      .map((v) => ({ ...w, [key]: v }))
      .filter(valid)
  }
  let w = START
  let now = await score(w)
  const mean = (m) => [...m.values()].reduce((a, b) => a + b, 0) / m.size
  const start = Date.now()
  console.log(`start ${(100 * mean(now)).toFixed(3)} over ${now.size}`)
  for (let pass = 1, moved = true; moved && pass <= 8; pass++) {
    moved = false
    for (const key of Object.keys(START)) {
      let best = null
      for (const next of options(w, key)) {
        const values = await score(next)
        const c = change([...values].map(([i, v]) => v - now.get(i)))
        if (c.change > c.error && (best === null || c.change > best.c.change))
          best = { next, values, c }
      }
      if (best === null) continue
      console.log(
        `${pass} ${key} ${w[key].toFixed(3)} -> ${best.next[key].toFixed(3)} +${(100 * best.c.change).toFixed(3)} (error ${(100 * best.c.error).toFixed(3)}) lugar ${(100 * mean(best.values)).toFixed(3)} ${Math.round((Date.now() - start) / 1000)}s`,
      )
      w = best.next
      now = best.values
      moved = true
    }
  }
  writeFileSync(out, JSON.stringify(w, null, 2))
  console.log(w)
  for (const worker of workers) await worker.terminate()
}
