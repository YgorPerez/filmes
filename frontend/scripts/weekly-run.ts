// What the two jobs of the weekly update of the Catálogo (`weekly-catalog.ts`
// builds the database, `weekly-publish.ts` puts it live) do the same way: they
// run commands and the VPS's scripts without quoting them, time their steps,
// and stop with a reason that may be public.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { spawnSync } from 'node:child_process'
import { keyFile } from './ssh-key.ts'
import { duration } from './stopwatch.ts'
import { overSsh, type Target, type Vps } from './vps.ts'
import { vpsReason } from './weekly-catalog-plan.ts'

export type Env = Record<string, string | undefined>

/** The line of `GITHUB_OUTPUT` with why a job stopped, for the issue
 * (`.github/scripts/weekly-issue.ts`): the sentences of the public log. */
export const stoppedOutput = (reasons: readonly string[]) =>
  `stopped=${JSON.stringify(reasons)}\n`

/** What a command gave back. */
type Ran = { status: number | null; stdout: string; stderr: string }

/** Runs a command with exactly `env`. */
export type Tool = (
  command: string,
  args: readonly string[],
  options: { env: Env },
) => Ran

/** Why the run stopped, in words that may be public. */
export class Stopped extends Error {}

/** Does what only throws words made for the log: `vps.ts` and
 * `catalog-store.ts` never say the host, the key or what a file holds. */
export function plainly<T>(does: () => T): T {
  try {
    return does()
  } catch (error) {
    throw new Stopped(error instanceof Error ? error.message : 'no reason')
  }
}

/** An error nobody foresaw, by its kind: its words may be private. */
export function kindOf(error: unknown) {
  if (!(error instanceof Error)) return 'an unknown error'
  const { code } = error as NodeJS.ErrnoException
  return typeof code === 'string' && /^\w+$/.test(code)
    ? `${error.name} ${code}`
    : error.name
}

// --- steps -------------------------------------------------------------------

/** How long each step took. */
export type Phases = { name: string; ms: number }[]

/** Runs the steps of a job: says each one, keeps its time in `phases`, and
 * puts its name on the reason it stopped for. A step may be a promise. */
export const timed =
  (say: (line: string) => void, phases: Phases) =>
  <T>(name: string, does: () => T): T => {
    say(`${name}…`)
    const start = performance.now()
    const end = () => {
      const ms = performance.now() - start
      phases.push({ name, ms })
      say(`${name} took ${duration(ms)}.`)
    }
    const failed = (error: unknown): never => {
      end()
      throw error instanceof Stopped
        ? new Stopped(`${name}: ${error.message}`)
        : error
    }
    let result: T
    try {
      result = does()
    } catch (error) {
      return failed(error)
    }
    if (result instanceof Promise)
      return result.then((value: unknown) => {
        end()
        return value
      }, failed) as T
    end()
    return result
  }

/** Why a job stopped, from what it threw. */
export const problemOf = (error: unknown, phases: Phases) =>
  error instanceof Stopped
    ? error.message
    : `${phases.at(-1)?.name ?? 'Start'}: ${kindOf(error)}`

export const table = (head: readonly string[], rows: readonly string[][]) =>
  [head, head.map(() => '---'), ...rows]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n')

// --- commands ----------------------------------------------------------------

/** What killed a command that gave no answer, from codes alone. */
function deathOf({ status, stdout, stderr }: Ran) {
  // `ERR_MODULE_NOT_FOUND` of Node, `ERR_PNPM_…`, or `code: 'ENOSPC'`.
  const code = /\bERR_[A-Z0-9_]+\b|(?<=\bcode: ')E[A-Z0-9]+(?=')/.exec(
    `${stderr}\n${stdout}`,
  )?.[0]
  const memory =
    status === 137 || /heap out of memory/.test(stderr)
      ? 'killed, perhaps for lack of memory'
      : undefined
  return [`exit ${status ?? 'by a signal'}`, memory, code]
    .filter(Boolean)
    .join(', ')
}

/** The engine's answer: the last line it printed, as JSON. */
export function answerOf({ stdout }: Ran): Record<string, unknown> {
  try {
    const answer: unknown = JSON.parse(stdout.trim().split('\n').at(-1) ?? '')
    if (typeof answer === 'object' && answer !== null)
      return answer as Record<string, unknown>
  } catch {
    // Not an answer: whoever asked says how the process ended.
  }
  return {}
}

/** Runs a command and returns what it printed; a failure stops the run with
 * the engine's code or the exit code. */
export function must(ran: Ran) {
  if (ran.status === 0) return ran
  const { code } = (answerOf(ran)['error'] ?? {}) as { code?: unknown }
  throw new Stopped(
    typeof code === 'string' && /^[a-z_]+$/.test(code) ? code : deathOf(ran),
  )
}

export type Git = (...args: string[]) => string

/** Fetches `master` to `FETCH_HEAD`; the schema its code expects. */
export function masterSchema(git: Git) {
  git('fetch', '--quiet', '--depth', '1', 'origin', 'master')
  const source = git(
    'show',
    'FETCH_HEAD:packages/engine/src/rebuild/schema-version.ts',
  )
  return Number(/SCHEMA_VERSION = (\d+)/.exec(source)?.[1])
}

export const pendingRelease = (master: number, live: number) =>
  `A database release is pending: master expects schema ${master}, and the live database has ${live}. Publish it by hand (pnpm db:publish --build), then run this again.`

// --- the machine -------------------------------------------------------------

/** Room for the output of the longest command: the engine prints a line for
 * each step. */
const MAX_OUTPUT = 256 * 1024 ** 2

export const spawnTool: Tool = (command, args, { env }) => {
  const { status, stdout, stderr } = spawnSync(command, args, {
    env,
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT,
  })
  return { status, stdout: stdout ?? '', stderr: stderr ?? '' }
}

/** The VPS from a runner. A first connection that times out is common there
 * (#1835), and by then the build took half an hour: it waits longer than a
 * deploy. What a script wrote as it failed never reaches the public log, only
 * the reason `vpsReason` knows in it. */
export function fromRunner(target: Target): Vps {
  let said = ''
  const vps = overSsh(
    { ...target, key: keyFile(target.key) },
    {
      waitsMs: [5_000, 15_000, 30_000, 60_000],
      say: (line) => console.log(`[vps] ${line}`),
      writeErr: (text) => {
        said += text
      },
    },
  )
  return {
    ...vps,
    run(script) {
      said = ''
      try {
        return vps.run(script)
      } catch (error) {
        const own = error instanceof Error ? error.message : ''
        throw new Error(vpsReason(`${said}\n${own}`))
      }
    },
  }
}
