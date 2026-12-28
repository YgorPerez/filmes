// Lanes: permanent worktrees with their own install, so a ticket starts
// without a new checkout and a new `pnpm install`, and a machine never has
// more agents at work than it can take (#3866, from wave's `lane.sh`).
//
//   node scripts/lane.ts take <branch> [<base>]  a free lane on <branch>, made
//                                                from <base> (origin/master)
//                                                when it is new; prints the path
//   node scripts/lane.ts release <number|path>   frees it, node_modules and all
//   node scripts/lane.ts list                    each lane and what it holds
//
// They live in `filmes-lanes/`, beside the main checkout. How many is up to
// what the machine has free: a lane goes to a new branch only with memory and
// CPU to spare, and a new lane needs disk too (#4667). `git config filmes.lanes
// <n>`, in the clone, caps them; 0 closes the machine. `git config filmes.cpu
// 90` lets the machine be that busy, in percent; 80 without it (#4679).
//
// A lane is free when it is on no branch, with no changed file and no commit
// that is on no remote. Only `release` frees one, and it refuses one with work
// in it, so a lane is never taken from under anyone.
//
// Runs on plain `node`, without `node_modules`.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statfsSync,
  writeFileSync,
} from 'node:fs'
import { availableParallelism, freemem } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { envWithoutHookGit } from './git-env.ts'
import { installHooks } from './install-hooks.ts'
import { machineLoad } from './local-workers.ts'
import { takeTurn } from './turn.ts'

import { workEvents, workFailure } from './work-events.ts'

class NoCapacity extends Error {}

const LOCK_PORT = 47_673
/** What an agent and its tests take, in GB, and what a lane's files do. */
const MEMORY = 4
const DISK = 15
/** How much of the CPU may be at work already, in percent. */
const CPU = 80

export type Machine = { memory: number; disk: number; cpu: number }

const readMachine = (folder: string): Machine => {
  const { bavail, bsize } = statfsSync(folder)
  return {
    memory: freemem() / 2 ** 30,
    disk: (bavail * bsize) / 2 ** 30,
    cpu: machineLoad() / availableParallelism(),
  }
}

/** Each reading that leaves no room for one more agent. */
export const roomProblems = (
  { memory, disk, cpu }: Machine,
  busiest = CPU,
): string[] => [
  ...(memory < MEMORY
    ? [`${memory.toFixed(1)} GB of memory free, and it takes ${MEMORY}`]
    : []),
  ...(disk < DISK
    ? [`${disk.toFixed(1)} GB of disk free, and it takes ${DISK}`]
    : []),
  ...(cpu * 100 > busiest
    ? [
        `${Math.round(cpu * 100)}% of the CPU busy, and the limit is ${busiest}%`,
      ]
    : []),
]

export type Lane = {
  number: number
  path: string
  branch: string | null
  /** What only this lane has; empty when nothing would be lost. */
  work: string[]
}

export function lanes(
  /** Any checkout of the clone. */
  folder: string,
  {
    machine = readMachine,
    install,
    log = () => {},
  }: {
    machine?: (folder: string) => Machine
    install: (lane: string) => void
    log?: (text: string) => void
  },
) {
  const run = (cwd: string, args: string[]) =>
    spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: envWithoutHookGit(),
      maxBuffer: 64 * 1024 * 1024,
    })
  const git = (cwd: string, ...args: string[]) => {
    const { status, stdout, stderr } = run(cwd, args)
    if (status !== 0) throw new Error(`git ${args.join(' ')}: ${stderr.trim()}`)
    return stdout.trim()
  }
  const main = dirname(
    git(folder, 'rev-parse', '--path-format=absolute', '--git-common-dir'),
  )
  const root = join(dirname(main), 'filmes-lanes')
  /** What the clone's config says of this machine. */
  const setting = (name: string, without: number, least: number) => {
    const said = run(main, ['config', '--get', name]).stdout.trim()
    if (said === '') return without
    const value = Number(said)
    if (!Number.isInteger(value) || value < least)
      throw new Error(
        `${name} is "${said}", and it has to be a whole number from ${least} up.`,
      )
    return value
  }
  const cap = setting('filmes.lanes', Infinity, 0)
  const busiest = setting('filmes.cpu', CPU, 1)

  const workIn = (path: string) => {
    const changed = git(path, 'status', '--porcelain')
      .split('\n')
      .filter(Boolean)
    const only = Number(
      git(path, 'rev-list', '--count', 'HEAD', '--not', '--remotes'),
    )
    return [
      ...(changed.length > 0 ? [`${changed.length} changed files`] : []),
      ...(only > 0 ? [`${only} commits on no remote`] : []),
    ]
  }

  const list = (): Lane[] =>
    git(main, 'worktree', 'list', '--porcelain')
      .split('\n\n')
      .flatMap((entry) => {
        const path = /^worktree (.+)$/m.exec(entry)?.[1]
        const number = /\/filmes-lanes\/lane-(\d+)$/.exec(path ?? '')?.[1]
        if (!path || !number || !existsSync(path)) return []
        const branch = /^branch refs\/heads\/(.+)$/m.exec(entry)?.[1] ?? null
        return [{ number: Number(number), path, branch, work: workIn(path) }]
      })
      .sort((a, b) => a.number - b.number)

  const isFree = ({ branch, work }: Lane) =>
    branch === null && work.length === 0

  /** Installs only when the lockfile is not the one of the last install. */
  const sync = (path: string) => {
    const stamp = join(
      git(path, 'rev-parse', '--path-format=absolute', '--git-dir'),
      'lane-lockfile',
    )
    const now = createHash('sha256')
      .update(readFileSync(join(path, 'pnpm-lock.yaml')))
      .digest('hex')
    if (existsSync(stamp) && readFileSync(stamp, 'utf8') === now) return
    install(path)
    writeFileSync(stamp, now)
  }

  /** The first free lane, or a new one, when there is room. */
  const place = (all: Lane[]) => {
    const free = all.find(isFree)
    if (all.filter((lane) => !isFree(lane)).length >= cap)
      throw new NoCapacity(
        `filmes.lanes caps this machine at ${cap}. Release one whose work is pushed, or use another machine:\n${describe(all)}`,
      )
    mkdirSync(root, { recursive: true })
    const read = machine(root)
    // A free lane has its files on the disk already.
    const problems = roomProblems(
      free ? { ...read, disk: Infinity } : read,
      busiest,
    )
    if (problems.length > 0)
      throw new NoCapacity(
        `no room for one more: ${problems.join('; ')}. Wait, or use another machine.`,
      )
    if (free) return free.path
    const taken = new Set(all.map(({ number }) => number))
    let number = 1
    while (taken.has(number) || existsSync(join(root, `lane-${number}`)))
      number++
    // As git writes a path, on Windows too.
    const path = join(root, `lane-${number}`).replaceAll('\\', '/')
    log(`Making ${path}`)
    git(main, 'worktree', 'add', '--detach', path, 'origin/master')
    return path
  }

  const acquire = async (branch: string, base: string) => {
    const release = await takeTurn([LOCK_PORT], () =>
      log('Waiting: another take or release is running.'),
    )
    let path: string
    try {
      git(main, 'fetch', '--quiet', 'origin')
      const all = list()
      const mine = all.find((lane) => lane.branch === branch)
      path = mine?.path ?? place(all)
      if (!mine) {
        const has = (ref: string) =>
          run(main, ['show-ref', '--verify', '--quiet', ref]).status === 0
        if (has(`refs/heads/${branch}`)) git(path, 'switch', '--quiet', branch)
        else if (has(`refs/remotes/origin/${branch}`))
          git(path, 'switch', '--quiet', '--track', `origin/${branch}`)
        else git(path, 'switch', '--quiet', '--no-track', '-c', branch, base)
      }
    } finally {
      release()
    }
    sync(path)
    return path
  }

  const take = async (branch: string, base = 'origin/master') => {
    const id = /^ticket\/([1-9]\d*)-/.exec(branch)?.[1]
    if (!id) return acquire(branch, base)
    const record = (...args: string[]) => {
      try {
        workEvents(main).record(id, ...args)
      } catch (error) {
        // A local journal failure must leave lane management usable.
        log(workFailure(error))
      }
    }
    record('lane-requested')
    try {
      const path = await acquire(branch, base)
      record('lane-acquired')
      return path
    } catch (error) {
      record(
        'wait',
        error instanceof NoCapacity ? 'machine-capacity' : 'failure',
      )
      throw error
    }
  }

  const release = async (which: string) => {
    const unlock = await takeTurn([LOCK_PORT], () =>
      log('Waiting: another take or release is running.'),
    )
    try {
      const lane = list().find(
        ({ number, path }) =>
          String(number) === which || resolve(path) === resolve(which),
      )
      if (!lane) throw new Error(`${which} is no lane.`)
      if (lane.work.length > 0)
        throw new Error(
          `lane ${lane.number} (${lane.branch ?? 'no branch'}) has ${lane.work.join(' and ')}. Commit and push first.`,
        )
      git(lane.path, 'switch', '--quiet', '--detach', 'origin/master')
      return lane
    } finally {
      unlock()
    }
  }

  return { take, release, list }
}

const describe = (all: readonly Lane[]) =>
  all
    .map(
      ({ number, path, branch, work }) =>
        `${number}  ${branch ?? (work.length > 0 ? 'no branch' : 'free')}  ${path}${work.length > 0 ? `  (${work.join(', ')})` : ''}`,
    )
    .join('\n')

if (import.meta.main) {
  const [command, first, second] = process.argv.slice(2)
  const log = (text: string) => console.error(`[lane] ${text}`)
  const all = lanes(process.cwd(), {
    log,
    install: (lane) => {
      log('Installing')
      const { status } = spawnSync(
        'pnpm install --frozen-lockfile --prefer-offline',
        // Its output goes to stderr: stdout is the path alone.
        { cwd: lane, shell: true, stdio: ['ignore', 2, 2] },
      )
      if (status !== 0) throw new Error(`pnpm install failed in ${lane}.`)
      const hooks = installHooks(lane)
      if (!hooks.ok) log(hooks.text)
    },
  })
  try {
    if (command === 'take' && first) console.log(await all.take(first, second))
    else if (command === 'release' && first) {
      const { number, branch } = await all.release(first)
      log(`Lane ${number} is free. ${branch ?? 'Its branch'} is still there.`)
    } else if (command === 'list')
      console.log(describe(all.list()) || 'No lane yet.')
    else {
      log(
        'usage: node scripts/lane.ts take <branch> [<base>] | release <number|path> | list',
      )
      process.exitCode = 2
    }
  } catch (error) {
    log((error as Error).message)
    process.exitCode = 1
  }
}
