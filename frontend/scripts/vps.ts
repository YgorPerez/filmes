// The app on the VPS, with the blue/green swap of pesquisa-relacionamentos
// (`frontend/scripts/vps.ts` there). `deploy.yml` calls it like this, from
// `frontend/`:
//
//   VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=<the key, or its path>] \
//     [FILMES_DATA_REMOTE=<git URL> FILMES_DATA_DEPLOY_KEY=<the key's text>] \
//     node scripts/vps.ts --publish .output <sha>
//   … node scripts/vps.ts --rollback [<sha>]
//   … node scripts/vps.ts --store <step>
//   … node scripts/vps.ts --social profiles|follows [--apply]
//   … node scripts/vps.ts --social keepers --account <slug> [--apply]
//
// `--publish` sends the `.output`, the `Dockerfile`, the vhost and the log
// rotation (`../nginx/`), builds the `filmes-app:sha-<sha>` image on the VPS
// and swaps the container. With `FILMES_DATA_REMOTE` and
// `FILMES_DATA_DEPLOY_KEY`, it also sets up the push of filmes-dados (ADR
// 0005): the key goes to the VPS inside the step's script, through ssh's
// stdin. `--rollback` swaps to an image the VPS already
// has: the previous deploy's, without the SHA, or the requested SHA's.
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
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { keyFile } from './ssh-key.ts'
import { stopwatch } from './stopwatch.ts'
import {
  HOST_CONFIG,
  type DataRepo,
  type Step,
  type SocialPart,
  type StoreStep,
  socialPlan,
  publishPlan,
  rollbackPlan,
  storePlan,
  prologue,
  vpsPaths,
} from './deploy-plan.ts'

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

function options({ port, key }: Target, portFlag: '-p' | '-P') {
  return [
    portFlag,
    port,
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    ...(key ? ['-i', key, '-o', 'IdentitiesOnly=yes'] : []),
  ]
}

function run(command: string, args: string[], cwd?: string, input?: string) {
  const r = spawnSync(command, args, {
    cwd,
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  if (r.status !== 0)
    throw new Error(`${command} failed (exited with ${r.status}).`)
  return r.stdout
}

/** `rsync -e` splits its command on spaces and honours single quotes. */
function shellWord(word: string) {
  return /^[\w@%+=:,./-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", `'\\''`)}'`
}

/** `rsync` with `ssh` on the target's port and key, its progress on the
 * terminal. */
function rsync(target: Target, args: string[], failed: string) {
  const ssh = ['ssh', ...options(target, '-p')].map(shellWord).join(' ')
  const r = spawnSync(
    'rsync',
    ['--compress', '--info=progress2', '-e', ssh, ...args],
    { stdio: 'inherit' },
  )
  if (r.status !== 0)
    throw new Error(`rsync failed (exited with ${r.status}); ${failed}`)
}

/** The real VPS: the script goes through `ssh`'s stdin, the files through
 * `scp`, and the database through `rsync`, which keeps the part of an
 * interrupted transfer and resumes it, with its progress on the terminal. */
export function overSsh(target: Target): Vps {
  const account = `${target.user}@${target.host}`
  const { upload } = vpsPaths()
  return {
    run: (script) =>
      run(
        'ssh',
        [...options(target, '-p'), account, 'bash -s'],
        undefined,
        `${prologue()}${script}`,
      ),
    upload: (folder, names) =>
      void run(
        'scp',
        [...options(target, '-P'), ...names, `${account}:${upload}/`],
        folder,
      ),
    send: (file, to) =>
      // Writes straight into the part, so an interrupted transfer keeps
      // what arrived and the next one only sends the rest.
      rsync(
        target,
        ['--inplace', file, `${account}:${to}`],
        'run it again to resume.',
      ),
    receive: (from, to) =>
      // The local file is the basis of the delta; the new one is written
      // beside it and renamed over it at the end, so an interrupted transfer
      // leaves the old file whole and its part in `.rsync-partial/`.
      rsync(
        target,
        ['--partial-dir=.rsync-partial', `${account}:${from}`, to],
        'the local database is as it was; run it again to resume.',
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
        say('The build goes to the VPS.')
        vps.upload(upload, step.upload)
      }
      if (step.send) {
        say(`${step.send.file} goes to ${step.send.to}.`)
        vps.send(step.send.file, step.send.to)
      }
    })
  clock.total()
}

/** Publishes the build's `.output` with the commit's SHA. */
export function publish({
  output,
  vps,
  say,
  now,
  ...plan
}: {
  output: string
  vps: Vps
  say: (l: string) => void
  now?: () => number
} & Parameters<typeof publishPlan>[0]) {
  const steps = publishPlan(plan)
  const work = mkdtempSync(join(tmpdir(), 'publish-filmes-'))
  try {
    // The whole `.output`: Nitro serves `public/` from Node itself, and
    // Nginx only proxies (`../nginx/filmes.conf`).
    run('tar', ['-czf', join(work, 'build.tar.gz'), '-C', output, '.'])
    const frontend = resolve(output, '..')
    copyFileSync(join(frontend, 'Dockerfile'), join(work, 'Dockerfile'))
    for (const [name] of HOST_CONFIG)
      copyFileSync(join(frontend, 'nginx', name), join(work, name))
    followThePlan({ steps, vps, upload: work, say, now })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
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
  const [mode, a, b] = process.argv.slice(2)
  const socialOptions = socialArgs(process.argv.slice(4))
  const target = targetFrom(process.env)
  const dataRepo = dataRepoFrom(process.env)
  const say = (line: string) => console.log(`[vps] ${line}`)
  const stop = (message: string) => {
    console.error(`[vps] ${message}`)
    process.exit(1)
  }
  if (typeof target === 'string') stop(target)
  else if (typeof dataRepo === 'string') stop(dataRepo)
  else {
    const vps = overSsh({ ...target, key: keyFile(target.key) })
    if (mode === '--publish' && a && b)
      publish({ output: resolve(a), sha: b, dataRepo, vps, say })
    else if (mode === '--rollback') rollback({ sha: a, vps, say })
    else if (mode === '--store' && a) store({ step: a as StoreStep, vps, say })
    else if (mode === '--social' && a && socialOptions)
      social({ part: a as SocialPart, ...socialOptions, vps, say })
    else
      stop(
        'Usage: VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=…] node scripts/vps.ts --publish <.output> <sha> | --rollback [<sha>] | --store <step> | --social profiles|follows|keepers [--account <slug>] [--apply]',
      )
  }
}
