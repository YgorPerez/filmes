// What the routine remembers between two runs (#2933), in `~/.local/state/filmes/routine/` (`FILMES_ROUTINE_DIR`): a
// file per Falha it is on, whether it is paused, and how the last run went. Numbers, states and commits only.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Failure } from '@filmes/engine'
import type { Proven } from './gate.ts'

/** Where a Falha stands. Each step can be run again from its phase. */
export type Phase =
  | 'investigating'
  | 'proved'
  | 'proposed'
  | 'merged'
  | 'release'
  | 'fixed'
  /** Its PR waits for the owner. */
  | 'blocked'

export type Job = {
  failure: number
  report: number
  client: Failure['client']
  /** The server itself or a Conta reported it. */
  vouched: boolean
  phase: Phase
  branch: string
  /** Runs that started the agent, one that died included. */
  tries: number
  /** Times the checks sent it back to the agent. */
  returns: number
  feedback: string | null
  /** The commit it started from, and the fix. */
  base: string | null
  fix: string | null
  proof: Proven['proof']
  /** The fix changes the app's native code. */
  native: boolean
  /** The files of the fix that change what a person sees. */
  screens: string[]
  title: string
  body: string
  /** What was pushed: the fix, or the version bump over it. */
  head: string | null
  pr: number | null
  /** Since when it waits, in epoch milliseconds. */
  since: number
  merge: string | null
  version: string | null
  /** The owner was told that it waits. */
  told: boolean
}

/** Starts of the agent a day, of its retries and returns too. Anyone can make
 * as many Falhas as they like, and with an account of theirs a Falha is
 * vouched for: both have a limit. */
const DAILY = { all: 12, strangers: 6 }
type Starts = { day: string } & typeof DAILY

const isStarts = (kept: Partial<Starts> | null): kept is Starts =>
  /^\d{4}-\d\d-\d\d$/.test(String(kept?.day)) &&
  Number.isSafeInteger(kept?.all) &&
  Number.isSafeInteger(kept?.strangers)

export type LastRun = {
  started: string
  ended: string
  result: 'nothing_new' | 'worked' | 'failed'
  /** Where each Falha of the run was left. */
  failures: Record<number, string>
  problem: string | null
}

export class State {
  readonly folder: string
  constructor(folder: string) {
    this.folder = folder
    mkdirSync(join(folder, 'jobs'), { recursive: true, mode: 0o700 })
  }

  at = (...names: string[]) => join(this.folder, ...names)

  /** Whole or not at all: a run may die at any point. */
  private write(file: string, value: unknown) {
    const next = `${file}.new`
    writeFileSync(next, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    renameSync(next, file)
  }

  /** Holds the routine for this process; null while another holds it. The
   * system lets go of it when the process ends, however it ends, and the
   * programs it started do not inherit it. */
  lock(): (() => void) | null {
    const db = new DatabaseSync(this.at('lock'), { timeout: 0 })
    try {
      db.exec('BEGIN EXCLUSIVE')
      return () => db.close()
    } catch {
      db.close()
      return null
    }
  }

  get paused() {
    return existsSync(this.at('paused'))
  }
  pause = () => writeFileSync(this.at('paused'), '')
  resume = () => rmSync(this.at('paused'), { force: true })

  /** The count starts with the first run ever, and one that is there is never
   * replaced; from then on, one that is not there was lost. */
  openCount(today: string) {
    const file = this.at('starts.json')
    if (!existsSync(file) && this.last() === null && this.jobs().length === 0)
      this.write(file, { day: today, all: 0, strangers: 0 })
  }

  /** The starts of the latest day seen, `today` or one after it: a clock that
   * goes back gives none anew. A count that was lost is a full one. */
  private starts(today: string): Starts {
    const file = this.at('starts.json')
    try {
      const kept = JSON.parse(readFileSync(file, 'utf8')) as Partial<Starts>
      if (isStarts(kept))
        return kept.day < today ? { day: today, all: 0, strangers: 0 } : kept
    } catch {
      // Missing or broken: below.
    }
    const full = { day: today, ...DAILY }
    this.write(file, full)
    return full
  }

  /** Whether the agent may start once more `today`. */
  mayStart(today: string, vouched: boolean) {
    const { all, strangers } = this.starts(today)
    return all < DAILY.all && (vouched || strangers < DAILY.strangers)
  }

  countStart(today: string, vouched: boolean) {
    const { day, all, strangers } = this.starts(today)
    this.write(this.at('starts.json'), {
      day,
      all: all + 1,
      strangers: strangers + (vouched ? 0 : 1),
    })
  }

  /** A start that did no work. */
  giveBack(today: string, vouched: boolean) {
    const { day, all, strangers } = this.starts(today)
    this.write(this.at('starts.json'), {
      day,
      all: Math.max(0, all - 1),
      strangers: Math.max(0, strangers - (vouched ? 0 : 1)),
    })
  }

  private job = (failure: number) => this.at('jobs', `${failure}.json`)
  jobs = (): Job[] =>
    readdirSync(this.at('jobs'))
      .filter((name) => /^\d+\.json$/.test(name))
      .map(
        (name) =>
          JSON.parse(readFileSync(this.at('jobs', name), 'utf8')) as Job,
      )
  save = (job: Job) => this.write(this.job(job.failure), job)
  drop = (failure: number) => rmSync(this.job(failure), { force: true })

  ended = (run: LastRun) => this.write(this.at('last-run.json'), run)
  last(): LastRun | null {
    const file = this.at('last-run.json')
    return existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf8')) as LastRun)
      : null
  }

  /** What went wrong, in full. It may quote a report, so it stays in a file
   * only this user reads, and the journal has its name. */
  keepError(failure: number | null, error: unknown) {
    const file = this.at(`error-${failure ?? 'run'}.txt`)
    const said = error instanceof Error ? (error.stack ?? '') : String(error)
    writeFileSync(file, said, { mode: 0o600 })
    return file
  }
}
