// The app on the VPS, with the blue/green swap of pesquisa-relacionamentos
// (`frontend/scripts/vps.ts` there). `deploy.yml` calls it like this, from
// `frontend/`:
//
//   VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=<the key, or its path>] \
//     [FILMES_DATA_REMOTE=<git URL> FILMES_DATA_DEPLOY_KEY=<the key's text>] \
//     [FILMES_MEDIAFUSION_POSTGRES_URL=<URL> FILMES_MEDIAFUSION_REDIS_URL=<URL>] \
//     [FILMES_TORRENTIO_URL=… FILMES_PROWLARR_INDEXERS=… (ADDON_SETTINGS)] \
//     node scripts/vps.ts --publish <sha> [<digest>]
//   … node scripts/vps.ts --finish
//   … node scripts/vps.ts --rollback [<sha>]
//   … node scripts/vps.ts --store <step>
//   … node scripts/vps.ts --social profiles|follows [--apply]
//   … node scripts/vps.ts --social keepers --account <slug> [--apply]
//
// `--publish` sends the vhost and the log rotation (`../nginx/`), pulls the
// image `deploy.yml` built and pushed to the registry, tags it
// `filmes-app:sha-<sha>` on the VPS and swaps the container. With
// `FILMES_DATA_REMOTE` and `FILMES_DATA_DEPLOY_KEY`, it also sets up the
// push of filmes-dados (ADR 0005): the key goes to the VPS inside the step's
// script, through ssh's stdin. With the two `FILMES_MEDIAFUSION_*` URLs,
// it runs our MediaFusion on those databases (#1934), the same way. Each
// of the addon settings (`ADDON_SETTINGS` in the plan, #2613) replaces the
// VPS's; the ones left out stay as they are. With the image's digest
// (`image-ready.ts`), only that image is pulled. The old container still runs
// when it ends: `--finish` retires it and sets up the addons, after the live
// site was checked.
// `--rollback` swaps to an image the VPS
// already has: the previous deploy's, without the SHA, or the requested
// SHA's.
// `--store` runs one step of the cutover to users.sqlite, or of its
// rollback (#483, `storePlan`); `cutover-wizard.sh` calls it step by step.
//
// What each step does on the VPS is the plan (`deploy-plan.ts`, ADR 0006).
// Here lives only what follows it: over SSH, or, in `vps.test.ts`, in a bash
// with a fake docker. The log says how long each step took
// (`stopwatch.ts`).
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { keyFile } from './ssh-key.ts'
import { duration, stopwatch } from './stopwatch.ts'
import {
  type DataRepo,
  type MediaFusionStores,
  type Step,
  type SocialPart,
  type StoreStep,
  mediafusionStoresProblem,
  addonSettingProblem,
  ADDON_SETTINGS,
  type AddonSettings,
  socialPlan,
  publishPlan,
  rollbackPlan,
  storePlan,
  finishPlan,
  prologue,
  settleScript,
  vpsPaths,
} from './deploy-plan.ts'

/** This script's `frontend/`. */
const FRONTEND = resolve(import.meta.dirname, '..')

/** The VPS as the deploy sees it: runs a script in the app folder,
 * receives files in `upload/`, and receives one big file at a path, resuming
 * an interrupted transfer. `receive` is the other way, for `db:pull`: a
 * file on the VPS comes to a local path, sending only what changed. */
export type Vps = {
  run: (script: string) => string
  upload: (folder: string, names: readonly string[]) => void
  send: (file: string, to: string) => void
  receive: (from: string, to: string) => void
}

export type Target = {
  host: string
  port: string
  user: string
  key?: string
}

export type SshCommandResult = {
  status: number | null
  signal?: NodeJS.Signals | null
  stdout: string
  stderr: string
  error?: Error
}

export type SshCommandRunner = (
  command: string,
  args: readonly string[],
  options: { cwd?: string; input?: string },
) => SshCommandResult

export type OverSshOptions = {
  /** Waits in milliseconds before each retry; its length is the retry count
   * (default: 3 growing waits). */
  waitsMs?: readonly number[]
  /** Initial TCP and SSH handshake timeout in seconds (default: 15). */
  connectTimeoutSeconds?: number
  /** Logs each retry before waiting. */
  say?: (line: string) => void
  /** Waits between retries. */
  wait?: (ms: number) => void
  /** Reports safe transport reasons and redacted remote diagnostics. */
  writeErr?: (text: string) => void
  /** Runs `ssh`, `scp`, or `rsync` (default: `spawnSync`). */
  exec?: SshCommandRunner
  /** Every command goes through one connection, whose socket is this path
   * (`sharedConnection`). Without it each one opens its own. */
  socket?: string
}

/** How long the shared connection outlives the last command, should this
 * process die before it closes it. */
const SHARED_FOR_SECONDS = 60

/** A socket for one connection that all of this process's commands share: each
 * new one costs 1.5 s. The first command opens it and it closes with the
 * process. */
function sharedConnection({ host }: Target) {
  const folder = mkdtempSync(join(tmpdir(), 'vps-'))
  const socket = join(folder, 's')
  process.on('exit', () => {
    spawnCommand('ssh', ['-o', `ControlPath=${socket}`, '-O', 'exit', host], {})
    rmSync(folder, { recursive: true, force: true })
  })
  return socket
}

/** Initial TCP and SSH handshake timeout: never kills a running command, only
 * bounds a hung connect so retries happen in seconds instead of minutes. */
const SSH_CONNECT_TIMEOUT_SECONDS = 15

/** The swap says nothing for 2 minutes while the new app warms up, long enough
 * for the network to forget the idle WireGuard tunnel: twice the runner heard
 * the end 3 minutes late. A sign of life each 15 s keeps it open. Up to 5
 * minutes without an answer pass, since the swap goes on by itself. */
const SSH_ALIVE = ['ServerAliveInterval=15', 'ServerAliveCountMax=20'] as const

/** What a transfer may take of the VPS, whose one vCPU and one disk serve the
 * site. The end of a 590 MB upload once held the site for 10 s (#4080), and
 * nobody knows yet whether by the disk or by the CPU: rsync there runs only when
 * nothing else wants either, and what goes up, in KiB/s of the compressed
 * stream, is slower than the disk writes. */
const GENTLE_RSYNC = '--rsync-path=nice -n 19 ionice -c 3 rsync'
const UPLOAD_LIMIT = '--bwlimit=8192'

/** Growing waits before each of the 3 retries of a failed SSH connection
 * (#1835): 2 s, 4 s, 8 s (4 attempts in total). */
const SSH_RETRY_WAITS_MS = [2_000, 4_000, 8_000] as const

/** OpenSSH lines emitted strictly before authentication and before any remote
 * command or transfer can start. Anything else (empty log, mid-session reset,
 * broken pipe, auth/host-key failure, remote exit) is never retried. */
const CONNECT_LINE =
  /^(?:ssh: connect to host .+ port \d+: |ssh: Could not resolve hostname .+:)/

const BANNER_LINE =
  /^(?:(?:kex_exchange_identification|ssh_exchange_identification):|Connection timed out during banner exchange|Banner exchange: Connection to )/

const isPreConnectLine = (line: string) =>
  CONNECT_LINE.test(line) || BANNER_LINE.test(line)

const BANNER_CLOSE_LINE = /^Connection closed by .+ port \d+$/

const SCP_CLOSE_LINE = /^(?:scp: Connection closed|lost connection)$/

function isPreConnectFailure(
  log: string,
  { allowScpClose = false }: { allowScpClose?: boolean } = {},
) {
  const lines = log
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (lines.length === 0) return false
  if (!lines.some(isPreConnectLine)) return false
  const hasBanner = lines.some((line) => BANNER_LINE.test(line))
  return lines.every(
    (line) =>
      isPreConnectLine(line) ||
      (hasBanner && BANNER_CLOSE_LINE.test(line)) ||
      (allowScpClose && SCP_CLOSE_LINE.test(line)),
  )
}

/** Whether `scp` lost its connection, before the files or among them. It is
 * safe to send them again: they go to `upload/`, which the step before emptied
 * and only the swap reads. */
function isDroppedCopy({ error, status, stderr }: SshCommandResult) {
  if (error) return false
  if (/Permission denied|Host key verification failed/.test(stderr))
    return false
  // OpenSSH 9 leaves 255 when the connection falls, and older ones 1.
  return (
    isPreConnectFailure(stderr, { allowScpClose: true }) ||
    status === 255 ||
    stderr.split(/\r?\n/).some((line) => SCP_CLOSE_LINE.test(line.trim()))
  )
}

/** The short reason in what OpenSSH wrote, without the host or port. */
function connectionReason(log: string) {
  return (
    [
      'Connection timed out',
      'Connection refused',
      'Connection closed by remote host',
      'Connection reset by peer',
      'closed by remote host',
      'Broken pipe',
      'not responding',
      'No route to host',
      'Network is unreachable',
      'Software caused connection abort',
      'mux_client',
      'Temporary failure in name resolution',
      'Permission denied',
      'Host key verification failed',
      'Connection closed',
      'lost connection',
    ].find((reason) => log.includes(reason)) ?? 'connection failed'
  )
}

function sleepSync(ms: number) {
  if (ms <= 0) return
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function options(
  { port, key }: Target,
  portFlag: '-p' | '-P',
  connectTimeoutSeconds: number,
  socket?: string,
) {
  const shared = socket
    ? [
        'ControlMaster=auto',
        `ControlPath=${socket}`,
        `ControlPersist=${SHARED_FOR_SECONDS}`,
      ]
    : []
  return [
    portFlag,
    port,
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    `ConnectTimeout=${connectTimeoutSeconds}`,
    ...[...SSH_ALIVE, ...shared].flatMap((option) => ['-o', option]),
    ...(key ? ['-i', key, '-o', 'IdentitiesOnly=yes'] : []),
  ]
}

const spawnCommand: SshCommandRunner = (command, args, opts) => {
  const r = spawnSync(command, args, {
    cwd: opts.cwd,
    input: opts.input,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  return {
    status: r.status,
    signal: r.signal,
    stdout: typeof r.stdout === 'string' ? r.stdout : '',
    stderr: typeof r.stderr === 'string' ? r.stderr : '',
    error: r.error,
  }
}

function withSshLog<T>(fn: (logFile: string) => T): { value: T; log: string } {
  const folder = mkdtempSync(join(tmpdir(), 'vps-ssh-'))
  const logFile = join(folder, 'ssh.log')
  try {
    const value = fn(logFile)
    let log = ''
    try {
      log = readFileSync(logFile, 'utf8')
    } catch {
      log = ''
    }
    return { value, log }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

function failureDetail(r: SshCommandResult) {
  if (r.error)
    return /^spawn (ssh|scp|rsync) [A-Z]+$/.test(r.error.message)
      ? r.error.message
      : 'command failed'
  if (r.signal) return `killed by ${r.signal}`
  return `exited with ${r.status}`
}

function attemptSuffix(attempt: number) {
  return attempt > 1 ? ` after ${attempt} attempts` : ''
}

/** `rsync -e` splits its command on spaces and honours single quotes. */
function shellWord(word: string) {
  return /^[\w@%+=:,./-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", `'\\''`)}'`
}

export class InitialSshTimeout extends Error {}

/** Runs a publication from CI. A first connection that timed out on every
 * attempt leaves the exit code 75: nothing ran on the VPS, and the workflow
 * publishes once more from a fresh runner. Any other failure is thrown. */
export function publication(publish: () => void) {
  try {
    publish()
  } catch (error) {
    if (!(error instanceof InitialSshTimeout)) throw error
    console.error(error.message)
    process.exitCode = 75
  }
}

type RetryConfig = {
  started: boolean
  waitsMs: readonly number[]
  say: (line: string) => void
  wait: (ms: number) => void
  writeErr: (text: string) => void
}

type SshSession = {
  retry: RetryConfig
  exec: SshCommandRunner
  account: string
  upload: string
  sshOpts: string[]
  scpOpts: string[]
}

/** Runs `attemptOnce` up to `1 + waitsMs.length` times, retrying only when
 * `canRetry` proves that running it again is safe. */
function runWithRetry(
  config: RetryConfig,
  command: 'ssh' | 'scp' | 'rsync',
  attemptOnce: () => { result: SshCommandResult; log: string },
  canRetry: (result: SshCommandResult, log: string) => boolean,
  formatError: (result: SshCommandResult, attempts: number) => string,
): SshCommandResult {
  const retries = config.waitsMs.length
  for (let attempt = 1; ; attempt += 1) {
    const { result, log } = attemptOnce()
    if (command === 'ssh' && result.stderr) config.writeErr(result.stderr)
    if (!result.error && result.status === 0) {
      config.started = true
      return result
    }
    const waitMs = config.waitsMs[attempt - 1]
    if (waitMs !== undefined && canRetry(result, log)) {
      config.say(
        `${command} connection failed (${connectionReason(log)}); retrying in ${duration(waitMs)} (${attempt}/${retries}).`,
      )
      config.wait(waitMs)
      continue
    }
    if (log) config.writeErr(connectionReason(log) + '\n')
    const message = formatError(result, attempt)
    // A later SSH timeout can follow a successful upload or container swap.
    if (
      !config.started &&
      command === 'ssh' &&
      canRetry(result, log) &&
      log.includes('Connection timed out')
    )
      throw new InitialSshTimeout(message)
    throw new Error(message)
  }
}

function runSsh(session: SshSession, script: string): string {
  return runWithRetry(
    session.retry,
    'ssh',
    () => {
      const { value: result, log } = withSshLog((logFile) =>
        session.exec(
          'ssh',
          ['-E', logFile, ...session.sshOpts, session.account, 'bash -s'],
          { input: `${prologue()}${script}` },
        ),
      )
      return { result, log }
    },
    (r, log) =>
      !r.error &&
      r.status === 255 &&
      r.stdout.length === 0 &&
      !r.stderr &&
      isPreConnectFailure(log),
    (r, attempts) =>
      `ssh failed${attemptSuffix(attempts)} (${failureDetail(r)}).`,
  ).stdout
}

function runScp(session: SshSession, folder: string, names: readonly string[]) {
  runWithRetry(
    session.retry,
    'scp',
    () => {
      const result = session.exec(
        'scp',
        [...session.scpOpts, ...names, `${session.account}:${session.upload}/`],
        { cwd: folder },
      )
      return { result, log: result.stderr }
    },
    isDroppedCopy,
    (r, attempts) =>
      `scp failed${attemptSuffix(attempts)} (${failureDetail(r)}).`,
  )
}

function runRsync(
  session: SshSession,
  args: string[],
  failed: string,
  cwd?: string,
) {
  runWithRetry(
    session.retry,
    'rsync',
    () => {
      const { value: result, log } = withSshLog((logFile) => {
        const ssh = ['ssh', '-E', logFile, ...session.sshOpts]
          .map(shellWord)
          .join(' ')
        return session.exec(
          'rsync',
          ['--compress', GENTLE_RSYNC, '-e', ssh, ...args],
          { cwd },
        )
      })
      return { result, log }
    },
    (r, log) =>
      !r.error &&
      r.status !== null &&
      r.status !== 0 &&
      isPreConnectFailure(log),
    (r, attempts) =>
      `rsync failed${attemptSuffix(attempts)} (${failureDetail(r)}); ${failed}`,
  )
}

/** The real VPS: the script goes through `ssh`'s stdin, the files through
 * `scp`, and the database through `rsync`, which keeps the part of an
 * interrupted transfer and resumes it.
 *
 * A connection that fails before anything runs on the VPS (DNS, TCP connect,
 * or banner exchange, proved by `ssh`'s own `-E` log and empty stdout) is
 * retried with growing waits (#1835), and so is a copy of files that lost its
 * connection midway. Any other ambiguous failure, or failure after the command
 * may have started, stops immediately without replaying. */
export function overSsh(target: Target, sshOptions: OverSshOptions = {}): Vps {
  const {
    waitsMs = SSH_RETRY_WAITS_MS,
    connectTimeoutSeconds = SSH_CONNECT_TIMEOUT_SECONDS,
    say = (line: string) => {
      console.error(`[vps] ${line}`)
    },
    wait = sleepSync,
    writeErr = (text: string) => {
      process.stderr.write(text)
    },
    exec = spawnCommand,
    socket,
  } = sshOptions
  const redact = (text: string) => {
    const safe = target.key ? text.replaceAll(target.key, '[key]') : text
    return safe.replaceAll(target.host, '[host]')
  }
  const session: SshSession = {
    retry: {
      started: false,
      waitsMs,
      say,
      wait,
      writeErr: (text) => writeErr(redact(text)),
    },
    exec(command, args, opts) {
      try {
        return exec(command, args, opts)
      } catch {
        // A spawn exception may contain the full argument list.
        throw new Error(`${command} could not start.`)
      }
    },
    account: `${target.user}@${target.host}`,
    upload: vpsPaths().upload,
    sshOpts: options(target, '-p', connectTimeoutSeconds, socket),
    scpOpts: options(target, '-P', connectTimeoutSeconds, socket),
  }

  return {
    run: (script) => redact(runSsh(session, script)),
    upload: (folder, names) => runScp(session, folder, names),
    send: (file, to) =>
      // Writes straight into the part, so an interrupted transfer keeps
      // what arrived and the next one only sends the rest. rsync runs in the
      // file's folder, as in `receive`.
      runRsync(
        session,
        [
          '--compress-choice=zstd',
          UPLOAD_LIMIT,
          '--inplace',
          `./${basename(file)}`,
          `${session.account}:${to}`,
        ],
        'run it again to resume.',
        dirname(file),
      ),
    receive: (from, to) =>
      // The local file is the basis of the delta; the new one is written
      // beside it and renamed over it at the end, so an interrupted transfer
      // leaves the old file whole and its part in `.rsync-partial/`. rsync
      // runs in the file's folder: it reads the `C:` of a Windows path as a
      // host.
      runRsync(
        session,
        [
          '--partial-dir=.rsync-partial',
          `${session.account}:${from}`,
          `./${basename(to)}`,
        ],
        'the local file is as it was; run it again to resume.',
        dirname(to),
      ),
  }
}

/** Follows the plan on the VPS, step by step, with each one's time in the
 * log. */
export function followThePlan({
  steps,
  vps,
  upload,
  say,
  now,
}: {
  steps: Step[]
  vps: Vps
  /** The local folder the steps' `upload` comes from. */
  upload?: string
  say: (line: string) => void
  now?: () => number
}) {
  const clock = stopwatch(say, now)
  for (const step of steps)
    clock.step(step.name, () => {
      const output = vps.run(step.script).trim()
      if (output) say(output)
      if (step.upload) {
        if (!upload) throw new Error(`The ${step.name} step needs an upload.`)
        say('The host configuration goes to the VPS.')
        vps.upload(upload, step.upload)
      }
      if (step.send) {
        say(`${step.send.file} goes to ${step.send.to}.`)
        vps.send(step.send.file, step.send.to)
      }
    })
  clock.total()
}

/** Publishes the commit's image, already in the registry, with the host
 * configuration from `frontend/nginx/`. */
export function publish({
  frontend = FRONTEND,
  vps,
  say,
  now,
  ...plan
}: {
  /** The `frontend/` folder the host configuration comes from. */
  frontend?: string
  vps: Vps
  say: (l: string) => void
  now?: () => number
} & Parameters<typeof publishPlan>[0]) {
  const steps = publishPlan(plan)
  followThePlan({ steps, vps, upload: join(frontend, 'nginx'), say, now })
}

/** What is left of a publication once the live site was checked. */
export function finish({
  vps,
  say,
  now,
  paths,
}: {
  vps: Vps
  say: (l: string) => void
  now?: () => number
  paths?: Parameters<typeof finishPlan>[0]
}) {
  followThePlan({ steps: finishPlan(paths), vps, say, now })
}

/** Rolls back to an image the VPS kept: the requested SHA's, or the previous
 * deploy's. The vhost stays as it is. */
export function rollback({
  sha,
  vps,
  say,
  now,
  paths,
}: {
  sha?: string
  vps: Vps
  say: (l: string) => void
  now?: () => number
} & Omit<Parameters<typeof rollbackPlan>[0], 'sha'>) {
  // A deploy that died halfway may have left `previous` one behind.
  const settled = vps.run(settleScript(paths)).trim()
  if (settled) say(settled)
  const target = sha ?? vps.run('cat previous 2>/dev/null || true').trim()
  if (!target) throw new Error('The VPS kept no previous deploy: give the SHA.')
  const steps = rollbackPlan({ sha: target, paths })
  say(`Rolling back to sha-${target}.`)
  followThePlan({ steps, vps, say, now })
}

/** One step of the cutover to users.sqlite or of its rollback, on the
 * VPS. */
export function store({
  step,
  vps,
  say,
  now,
  paths,
}: {
  step: StoreStep
  vps: Vps
  say: (l: string) => void
  now?: () => number
} & Omit<Parameters<typeof storePlan>[0], 'step'>) {
  followThePlan({ steps: storePlan({ step, paths }), vps, say, now })
}

/** One part of the one-off of map #1151 (#1152) on the VPS: its counts,
 * and the change only with `apply` (`socialPlan`). */
export function social({
  vps,
  say,
  now,
  ...plan
}: {
  vps: Vps
  say: (l: string) => void
  now?: () => number
} & Parameters<typeof socialPlan>[0]) {
  followThePlan({ steps: socialPlan(plan), vps, say, now })
}

/** `--social`'s arguments after the part: `--apply` and `--account <slug>`,
 * or null for anything else. */
export function socialArgs(args: readonly string[]) {
  const options: { apply: boolean; account?: string } = { apply: false }
  for (let i = 0; i < args.length; i += 1) {
    const value = args[i + 1]
    if (args[i] === '--apply') options.apply = true
    else if (args[i] === '--account' && value !== undefined) {
      options.account = value
      i += 1
    } else return null
  }
  return options
}

/** filmes-dados' remote and deploy key from the environment: both, or
 * neither (the deploy then leaves the VPS's as they are). The message names
 * the variable, never its value. */
export function dataRepoFrom(
  env: Record<string, string | undefined>,
): DataRepo | undefined | string {
  const remote = env.FILMES_DATA_REMOTE
  const key = env.FILMES_DATA_DEPLOY_KEY
  if (!remote && !key) return undefined
  if (!remote)
    return 'FILMES_DATA_REMOTE is missing (FILMES_DATA_DEPLOY_KEY is set).'
  if (!key)
    return 'FILMES_DATA_DEPLOY_KEY is missing (FILMES_DATA_REMOTE is set).'
  return { remote, key: key.replaceAll('\r\n', '\n') }
}

/** MediaFusion's databases from the environment
 * (`FILMES_MEDIAFUSION_POSTGRES_URL`, `FILMES_MEDIAFUSION_REDIS_URL`): both,
 * or neither (the VPS keeps the ones it has). One without the other, or one
 * that is not a URL of its kind, is a warning, never a stop: the deploy goes
 * on as if neither were set. The warning names the variable, never its
 * value. */
export function mediafusionFrom(env: Record<string, string | undefined>): {
  stores?: MediaFusionStores
  warning?: string
} {
  // An unset GitHub secret arrives empty, not missing.
  const postgres = env.FILMES_MEDIAFUSION_POSTGRES_URL?.trim()
  const redis = env.FILMES_MEDIAFUSION_REDIS_URL?.trim()
  if (!postgres && !redis) return {}
  const missing = !postgres
    ? 'FILMES_MEDIAFUSION_POSTGRES_URL'
    : !redis
      ? 'FILMES_MEDIAFUSION_REDIS_URL'
      : undefined
  const stores = { postgres: postgres ?? '', redis: redis ?? '' }
  const problem = missing
    ? `${missing} is missing`
    : mediafusionStoresProblem(stores)?.replace(/\.$/, '')
  if (problem)
    return {
      warning: `${problem}: MediaFusion's databases on the VPS stay as they are.`,
    }
  return { stores }
}

/** A JSON setting in one line, as `app.env` takes it; empty, which is no
 * right setting, when it is not JSON. */
function inOneLine(json: string) {
  try {
    return JSON.stringify(JSON.parse(json))
  } catch {
    // Its parser's message quotes the value: the caller warns by name.
    return ''
  }
}

/** The addon settings from the environment (`ADDON_SETTINGS`): each one
 * set and right goes to the VPS. One that is wrong is a warning, never a
 * stop, and the VPS keeps its own; the warning names the variable, never
 * its value. */
export function addonSettingsFrom(env: Record<string, string | undefined>): {
  settings: AddonSettings
  warnings: string[]
} {
  const settings: AddonSettings = {}
  const warnings: string[] = []
  for (const name of Object.keys(ADDON_SETTINGS) as (keyof AddonSettings)[]) {
    // An unset GitHub secret arrives empty, not missing.
    const given = env[name]?.replaceAll('\r\n', '\n').trim()
    if (!given) continue
    const value = ADDON_SETTINGS[name] === 'json' ? inOneLine(given) : given
    const problem = addonSettingProblem(name, value)
    if (problem)
      warnings.push(`${problem.replace(/\.$/, '')}: the VPS keeps its own.`)
    else settings[name] = value
  }
  return { settings, warnings }
}

/** The VPS from the `VPS_*` environment variables. Each is checked before
 * the first step; the message names the variable, never its value. */
export function targetFrom(
  env: Record<string, string | undefined>,
): Target | string {
  // An unset GitHub secret arrives empty, not missing.
  const host = env.VPS_HOST
  const user = env.VPS_USER || 'root'
  const port = env.VPS_PORT || '22'
  const key = env.VPS_SSH_KEY
  if (!host) return 'VPS_HOST is missing.'
  if (!/^[A-Za-z0-9.-]+$/.test(host)) return 'VPS_HOST is not a host name.'
  if (!/^[a-z_][a-z0-9_-]*$/.test(user)) return 'VPS_USER is not a user name.'
  if (!/^\d{1,5}$/.test(port)) return 'VPS_PORT is not a port.'
  return { host, user, port, key: key || undefined }
}

if (import.meta.main) {
  const [mode, a] = process.argv.slice(2)
  const socialOptions = socialArgs(process.argv.slice(4))
  const target = targetFrom(process.env)
  const dataRepo = dataRepoFrom(process.env)
  const { stores: mediafusion, warning } = mediafusionFrom(process.env)
  const { settings: addons, warnings } = addonSettingsFrom(process.env)
  const say = (line: string) => console.log(`[vps] ${line}`)
  const stop = (message: string) => {
    console.error(`[vps] ${message}`)
    process.exit(1)
  }
  if (typeof target === 'string') stop(target)
  else if (typeof dataRepo === 'string') stop(dataRepo)
  else {
    const vps = overSsh(
      { ...target, key: keyFile(target.key) },
      { say, socket: sharedConnection(target) },
    )
    if (mode === '--publish' && a) {
      // On GitHub Actions, `::warning::` makes it an annotation of the run.
      for (const line of [warning, ...warnings].filter(Boolean))
        console.log(
          `${process.env.GITHUB_ACTIONS ? '::warning::' : ''}[vps] ${line}`,
        )
      publication(() => {
        publish({
          sha: a,
          digest: process.argv[4],
          dataRepo,
          mediafusion,
          addons,
          // The app's update key (#2757); an unset secret arrives empty.
          updates:
            process.env.FILMES_UPDATES_KEY?.replaceAll('\r\n', '\n') ||
            undefined,
          // What sealed the source maps of the image (#2929).
          sourceMaps: process.env.FILMES_SOURCE_MAPS_KEY || undefined,
          vps,
          say,
        })
      })
    } else if (mode === '--finish') finish({ vps, say })
    else if (mode === '--rollback') rollback({ sha: a, vps, say })
    else if (mode === '--store' && a) store({ step: a as StoreStep, vps, say })
    else if (mode === '--social' && a && socialOptions)
      social({ part: a as SocialPart, ...socialOptions, vps, say })
    else
      stop(
        'Usage: VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=…] node scripts/vps.ts --publish <sha> [<digest>] | --finish | --rollback [<sha>] | --store <step> | --social profiles|follows|keepers [--account <slug>] [--apply]',
      )
  }
}
