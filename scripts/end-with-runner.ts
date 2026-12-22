// A test run ends with the commands that started it (#2886). `pnpm test` is
// a chain (pnpm, a shell, `vp`, Vitest), and a SIGKILL on one of its links,
// as a timeout sends, does not reach the ones below. A global setup of each
// Vitest config, and of the e2e: only the run's main process loads it, and
// its workers and its Chrome end with it.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

const CHECK_MS = 1000

/** The parent of `pid`, if it runs a script: a program that may end while
 * the run goes on, as the shell of a run in the background, is not. */
function runnerOf(pid: number): number | undefined {
  try {
    // `pid (name) state parent …`, and the name may hold a parenthesis.
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    const parent = Number(stat.slice(stat.lastIndexOf(')')).split(' ')[2])
    const [program = '', option] = readFileSync(
      `/proc/${parent}/cmdline`,
      'utf8',
    ).split('\0')
    const name = basename(program)
    if (
      name === 'sh' ? option === '-c' : /^(node|vp|pnpm(-native)?)$/u.test(name)
    )
      return parent
  } catch {
    // It ended as we looked.
  }
  return undefined
}

/** The commands above this process, the nearest first. */
function runners(): number[] {
  const chain: number[] = []
  let pid = runnerOf(process.pid)
  while (pid !== undefined) {
    chain.push(pid)
    pid = runnerOf(pid)
  }
  return chain
}

/** Outside Linux, only the process right above. */
function parentIsUp(parent: number) {
  try {
    return process.kill(parent, 0)
  } catch {
    return false
  }
}

let watching = false

export default function endWithRunner() {
  if (watching) return
  watching = true
  const started = runners()
  const parent = process.ppid
  const isUp =
    process.platform === 'linux'
      ? () => {
          const now = new Set(runners())
          return started.every((pid) => now.has(pid))
        }
      : () => parentIsUp(parent)
  setInterval(() => {
    if (!isUp()) process.exit(1)
  }, CHECK_MS).unref()
}
