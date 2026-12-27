// Where the routine runs code it did not write: the agent, the tests of what the agent changed, and the build of an APK
// that has it. bubblewrap gives
// a machine with no network, none of this user's files, no login, no key and no socket of the desktop. The checkout
// is there under an overlay: what is written goes to `layer`, and the checkout outside stays as it was.

import { execFileSync, spawn } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const HOME = '/home/agent'
const BWRAP = '/usr/bin/bwrap'

/** What of `/etc` a program needs: no account of this machine. */
const ETC = [
  'alternatives',
  'ca-certificates',
  'fonts',
  'java-21-openjdk',
  'ld.so.cache',
  'ld.so.conf',
  'ld.so.conf.d',
  'mime.types',
  'ssl',
]

export type Sandbox = {
  /** The checkout with its dependencies, which nothing inside changes. */
  checkout: string
  /** Holds what a run writes: `files` over the checkout, `home` and `tmp`. */
  layer: string
  /** Where the checkout is inside; the same path as outside by default. */
  at?: string
}

export type SandboxRun = {
  command: readonly string[]
  /** Relative to the checkout. */
  cwd?: string
  env?: Record<string, string>
  input?: string
  timeoutMs: number
  /** More of this machine, read only: `[here, inside]`. */
  readable?: readonly (readonly [string, string])[]
  /** Folders of this machine the run may change: `[here, inside]`. */
  writable?: readonly (readonly [string, string])[]
  /** Folders whose changes stay in the layer, like the checkout's. */
  layered?: readonly (readonly [string, string])[]
}

/** A seccomp filter (x86-64) that refuses netlink sockets. Chrome finds no
 * interface but the loopback in there and says it is offline, and the app
 * shows "Sem conexão"; when it cannot ask, it says it is online. */
const NO_NETLINK = Buffer.concat(
  (
    [
      [0x20, 0, 0, 4], // the architecture
      [0x15, 0, 5, 0xc000003e], // x86-64, or allow
      [0x20, 0, 0, 0], // the call
      [0x15, 0, 3, 41], // socket, or allow
      [0x20, 0, 0, 16], // its family
      [0x15, 0, 1, 16], // AF_NETLINK, or allow
      [0x06, 0, 0, 0x50000 | 97], // EAFNOSUPPORT
      [0x06, 0, 0, 0x7fff0000], // allow
    ] as const
  ).map(([code, yes, no, value]) => {
    const line = Buffer.alloc(8)
    line.writeUInt16LE(code, 0)
    line.writeUInt8(yes, 2)
    line.writeUInt8(no, 3)
    line.writeUInt32LE(value, 4)
    return line
  }),
)

type Ended = { code: number | null; output: string; errors: string }

/** The part of an output that is kept, from its end. */
const KEPT = 4 * 1024 * 1024

const pair = (flag: string, from: string, to = from) => [flag, from, to]

function overlay(source: string, folder: string, at = source) {
  const work = `${folder}.work`
  mkdirSync(folder, { recursive: true })
  mkdirSync(work, { recursive: true })
  return ['--overlay-src', source, '--overlay', folder, work, at]
}

/** Android's builds, when this machine has them: Gradle's downloads without
 * its settings, which may hold a key. */
function android(layer: string) {
  const gradle = join(homedir(), '.gradle')
  const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Android', 'Sdk')
  if (!existsSync(join(gradle, 'caches')) || !existsSync(sdk)) return []
  const maven = join(homedir(), '.m2', 'repository')
  return [
    ...['caches', 'jdks', 'wrapper'].flatMap((name) =>
      overlay(
        join(gradle, name),
        join(layer, `gradle-${name}`),
        `${HOME}/.gradle/${name}`,
      ),
    ),
    ...pair('--ro-bind', sdk, `${HOME}/Android/Sdk`),
    ...pair('--ro-bind-try', maven, `${HOME}/.m2/repository`),
    '--setenv',
    'ANDROID_HOME',
    `${HOME}/Android/Sdk`,
  ]
}

/** `bwrap`'s arguments. */
/** The files of /etc that name the user and the hosts, without this
 * machine's. */
function names(layer: string) {
  const accounts = join(layer, 'passwd')
  const { uid, gid } = { uid: process.getuid!(), gid: process.getgid!() }
  writeFileSync(accounts, `agent:x:${uid}:${gid}::${HOME}:/bin/bash\n`)
  // The app's stand-in servers listen on `localhost`.
  const hosts = join(layer, 'hosts')
  writeFileSync(hosts, '127.0.0.1 localhost\n')
  return [
    ...pair('--ro-bind', accounts, '/etc/passwd'),
    ...pair('--ro-bind', hosts, '/etc/hosts'),
  ]
}

function sandboxArgs(
  { checkout, layer, at = checkout }: Sandbox,
  {
    command,
    cwd = '.',
    env = {},
    readable = [],
    writable = [],
    layered = [],
  }: SandboxRun,
): string[] {
  const home = join(layer, 'home')
  const temporary = join(layer, 'tmp')
  mkdirSync(home, { recursive: true })
  mkdirSync(temporary, { recursive: true })
  const node = dirname(realpathSync(process.execPath))
  const corepack = join(homedir(), '.cache', 'node', 'corepack')
  return [
    '--unshare-all',
    '--die-with-parent',
    '--new-session',
    '--clearenv',
    '--seccomp',
    '3',
    ...pair('--ro-bind', '/usr'),
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => [
      '--symlink',
      `usr/${name}`,
      `/${name}`,
    ]),
    ...ETC.flatMap((name) => pair('--ro-bind-try', `/etc/${name}`)),
    ...names(layer),
    ...pair('--ro-bind-try', '/opt/google/chrome'),
    '--proc',
    '/proc',
    '--dev',
    '/dev',
    ...pair('--bind', temporary, '/tmp'),
    ...pair('--bind', home, HOME),
    ...pair('--ro-bind-try', corepack, `${HOME}/.cache/node/corepack`),
    ...pair('--ro-bind', join(node, 'node'), '/opt/node/node'),
    ...android(layer),
    ...overlay(checkout, join(layer, 'files'), at),
    ...readable.flatMap(([here, inside]) => pair('--ro-bind', here, inside)),
    ...layered.flatMap(([here, inside], i) =>
      overlay(here, join(layer, `layered-${i}`), inside),
    ),
    ...writable.flatMap(([here, inside]) => pair('--bind', here, inside)),
    '--chdir',
    join(at, cwd),
    ...Object.entries({
      HOME,
      USER: 'agent',
      LANG: 'C.UTF-8',
      PATH: '/opt/node:/usr/bin',
      COREPACK_ENABLE_NETWORK: '0',
      ...env,
    }).flatMap(([name, value]) => ['--setenv', name, value]),
    '--',
    ...command,
  ]
}

/** Runs one command in there. `code` is null when it took too long. */
export function runInSandbox(sandbox: Sandbox, run: SandboxRun) {
  return new Promise<Ended>((ended, failed) => {
    const args = sandboxArgs(sandbox, run)
    const filter = join(sandbox.layer, 'seccomp')
    writeFileSync(filter, NO_NETLINK)
    const opened = openSync(filter, 'r')
    const child = spawn(BWRAP, args, {
      stdio: ['pipe', 'pipe', 'pipe', opened],
      env: {},
    })
    closeSync(opened)
    let output = ''
    let errors = ''
    let late = false
    child.stdout!.on('data', (part) => {
      output = (output + String(part)).slice(-KEPT)
    })
    child.stderr!.on('data', (part) => {
      errors = (errors + String(part)).slice(-KEPT)
    })
    // bubblewrap's own end takes everything inside with it.
    const timer = setTimeout(() => {
      late = true
      child.kill('SIGKILL')
    }, run.timeoutMs)
    child.on('error', failed)
    child.on('close', (code) => {
      clearTimeout(timer)
      ended({ code: late ? null : code, output, errors })
    })
    child.stdin!.on('error', () => undefined)
    child.stdin!.end(run.input ?? '')
  })
}

/** Deletes what runs left. The kernel leaves a folder no one may read, and so
 * may what ran. */
export function discard(folder: string) {
  if (!existsSync(folder)) return
  // Restore POSIX permissions without following links. Windows has no chmod.
  if (process.platform !== 'win32')
    execFileSync('chmod', ['-R', '-f', 'u+rwX', '--', folder])
  rmSync(folder, { recursive: true, force: true })
}
