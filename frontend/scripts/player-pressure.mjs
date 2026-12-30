// Sample system-wide contention independently of the browser.
import { readFileSync, existsSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const [, , pid, output] = process.argv
function sample() {
  const values = readFileSync('/proc/stat', 'utf8')
    .split('\n')[0]
    .trim()
    .split(/\s+/)
    .slice(1, 9)
    .map(Number)
  const mem = readFileSync('/proc/meminfo', 'utf8')
  const available = Math.round(
    Number(/MemAvailable:\s+(\d+)/.exec(mem)[1]) / 1024,
  )
  const pressure = ['cpu', 'memory'].map((resource) =>
    Number(
      /some avg10=([\d.]+)/.exec(
        readFileSync('/proc/pressure/' + resource, 'utf8'),
      )[1],
    ),
  )
  return {
    idle: values[3] + values[4],
    total: values.reduce((a, b) => a + b),
    available,
    pressure,
  }
}
let prior = sample()
while (existsSync('/proc/' + pid)) {
  await sleep(5000)
  const now = sample()
  const busy = Math.round(
    100 * (1 - (now.idle - prior.idle) / (now.total - prior.total)),
  )
  const completed = readFileSync(output, 'utf8')
    .split('\n')
    .filter((s) => s.startsWith('{"player"')).length
  console.log(
    [Date.now(), completed, busy, now.available, ...now.pressure].join(','),
  )
  prior = now
}
