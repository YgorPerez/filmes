// Compares two builds of the lab app on the phone (#6350), from a plan. The
// rule is in phone-compare.ts; the plan, its recordings and how it goes on
// after a stop, in phone-compare-record.ts.
//
//   node packages/finder/phone-compare-run.ts package <plan.json> <new folder> [--blocks 2]
//   node packages/finder/phone-compare-run.ts check <plan.json> [<out> <server checkout>]
//   node packages/finder/phone-compare-run.ts run <plan.json> <out> <server checkout> --serial <serial> [--blocks 2]
//   node packages/finder/phone-compare-run.ts finish <plan.json> <out>
//   node packages/finder/phone-compare-run.ts look <out> <recording> <index> right|wrong <why>
//
// `package` writes what the device queue gets: request.json, plan.zip and the
// APKs (phone-compare-request.ts). There each `apk` of the plan is a path from
// the plan, and `sha256` may be left out. `check` uses no phone: with a server
// checkout, it also starts that server and stops it.
// `run` uses the phone: 12 recordings, or those missing. `--blocks 2` adds a
// block to a finished run. `finish` reads the videos, without the phone, and
// judges the whole blocks there are. It lists the pages that need a `look`.
// The server checkout is at the plan's commit, with `pnpm --filter frontend
// build` done. The APKs are beside the plan. A plan:
//
//   { "ticket": "filmes#6352", "app": "cloud.temestudo.finder.lab", "profile": "Bruno", "server": "<commit>",
//     "builds": { "a": { "apk": "a.apk", "sha256": "…", "commit": "…" }, "b": { … } },
//     "changes": { "#6310": { "gain": ["back-list"], "touches": ["open-list"] } },
//     "control": "back-settings", "pause": 1500 }
//
// To check a shorter pause: one build, and "pauses": [3000, 1500] in place of
// "changes", "control" and "pause".
//
// `run` and `finish` exit with 0: recorded, or all passed; 1: a change failed;
// 2: unproven; 4: stopped, and what it prints says what to do; 5: an error.
// Ctrl-C stops `run` and leaves the phone free. Videos stay on this machine; only
// `<out>/send` leaves it.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  decideLook,
  finish,
  record,
  type Phone,
} from './phone-compare-record.ts'
import { packageOf, zipOf } from './phone-compare-request.ts'
import {
  readBlocks,
  readPlan,
  verdictText,
  type Arm,
  type Plan,
} from './phone-compare.ts'
import {
  appDied,
  frontGuard,
  MAIN,
  STOP_RECORDER,
  STOP_TOUCHER,
} from './phone-latency.ts'
import { findOnScreen } from './phone-screen.ts'
import {
  causeOf,
  missed,
  stopError,
  stopText,
  type Stop,
} from './phone-stops.ts'

/** The phone's port: this machine's, out of the way of other servers. */
const PORTS = { 5182: 25182, 5181: 25181 }
const SERVER_MS = 180_000
const OPEN_MS = 60_000
/** What the first opening of a build goes on doing after its page came. */
const FIRST_OPENING_MS = 8000
const TOOL_MS = 600_000
/** What the measuring tool has to leave the phone alone once it must end. */
const TOOL_ENDS_MS = 15_000
const TOOL = join(import.meta.dirname, 'phone-latency-run.ts')
const DUMP = '/data/local/tmp/phone-compare.xml'

const option = (name: string) => {
  const at = process.argv.indexOf(name)
  return at > 0 ? process.argv[at + 1] : undefined
}
const sha256 = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex')

/** The plan, with its APKs beside it: nothing of this needs the phone. */
function planAt(file: string) {
  const plan = readPlan(JSON.parse(readFileSync(file, 'utf8')))
  const apks = dirname(resolve(file))
  for (const { apk, sha256: wanted } of Object.values(plan.builds))
    if (!existsSync(join(apks, apk)) || sha256(join(apks, apk)) !== wanted)
      throw new Error(`${apk} beside the plan is not the plan's build`)
  return { plan, apks }
}

const git = (folder: string, ...args: string[]) =>
  execFileSync('git', ['-C', folder, ...args], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim()
const HERE = import.meta.dirname
/** A commit the keeper can check out. */
function pushed(name: string) {
  const commit = git(HERE, 'rev-parse', '--verify', `${name}^{commit}`)
  if (!git(HERE, 'branch', '-r', '--contains', commit))
    throw new Error(`${name} is not on GitHub: push it first`)
  return commit
}

/** Writes the package of a plan in `to`, and says how to send it. */
function writePackage(file: string, to: string, blocks: number) {
  if (git(HERE, 'status', '--porcelain', '--', '.'))
    throw new Error('packages/finder has changes the keeper would not have')
  if (existsSync(to) && readdirSync(to).length)
    throw new Error(`${to} is not empty`)
  const here = (apk: string) => resolve(dirname(resolve(file)), apk)
  const made = packageOf(
    JSON.parse(readFileSync(file, 'utf8')),
    {
      tools: pushed('HEAD'),
      sha256: (apk) => sha256(here(apk)),
      commit: pushed,
    },
    blocks,
  )
  mkdirSync(to, { recursive: true })
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
  writeFileSync(join(to, 'request.json'), json(made.request))
  writeFileSync(join(to, 'plan.zip'), zipOf('plan.json', json(made.plan)))
  for (const [name, apk] of Object.entries(made.apks))
    copyFileSync(here(apk), join(to, name))
  const files = ['plan.zip', ...Object.keys(made.apks)]
  return `${made.request.minutes} minutes of the phone. In ${to}:\ndevq validate request.json ${files.map((name) => `--file ${name}`).join(' ')}`
}

/** Runs the phone's measuring tool, and throws what it says went wrong. Once
 * `interrupted`, it gives the tool time to undo what it did on the phone. */
async function runPhoneTool(
  log: string,
  args: string[],
  interrupted?: AbortSignal,
) {
  interrupted?.throwIfAborted()
  const child = spawn(process.execPath, [TOOL, ...args], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let said = ''
  child.stderr.setEncoding('utf8').on('data', (text) => (said += text))
  let ends: NodeJS.Timeout | undefined
  const stop = () => {
    child.kill('SIGINT')
    ends ??= setTimeout(() => child.kill('SIGKILL'), TOOL_ENDS_MS)
  }
  let late = false
  const limit = setTimeout(() => {
    late = true
    stop()
  }, TOOL_MS)
  interrupted?.addEventListener('abort', stop, { once: true })
  try {
    await once(child, 'close')
  } finally {
    clearTimeout(limit)
    clearTimeout(ends)
    interrupted?.removeEventListener('abort', stop)
  }
  const { exitCode: status, signalCode: signal } = child
  const cause = { code: late ? 'timeout' : undefined, signal, status }
  appendFileSync(
    log,
    `${new Date().toISOString()} ${args[0]} ${causeOf(cause)}\n${said}\n`,
  )
  if (status !== 0)
    throw new Error(
      /^Error: (.*)$/m.exec(said)?.[1] ??
        `${args[0]} ended with ${causeOf(cause)}`,
      { cause },
    )
}

/** The lab server of `checkout`, which both builds call. */
async function startServer(
  plan: Plan,
  checkout: string,
  out: string,
  interrupted: AbortSignal,
) {
  const head = git(checkout, 'rev-parse', 'HEAD')
  if (!head.startsWith(plan.server))
    throw new Error(`the server checkout is at ${head}, not at ${plan.server}`)
  const temp = join(out, 'server-temp')
  mkdirSync(temp, { recursive: true })
  // None of this machine's own settings or keys: the lab's people are invented.
  const env = { ...process.env }
  for (const name of Object.keys(env))
    if (!/^(path|pathext|systemroot|windir|comspec)$/i.test(name))
      delete env[name]
  for (const name of ['TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE'])
    env[name] = temp
  const log = openSync(join(out, 'server.log'), 'a')
  const child = spawn(
    process.execPath,
    ['--import', './e2e/finder-lab.ts', '.output/server/index.mjs'],
    {
      cwd: join(checkout, 'frontend'),
      env: {
        ...env,
        FILMES_LOCAL: join(temp, 'none.toml'),
        FINDER_FIXTURE_PORT: String(PORTS[5182]),
        FINDER_FIXTURE_GOOGLE_PORT: String(PORTS[5181]),
      },
      windowsHide: true,
      stdio: ['ignore', log, log, 'ipc'],
    },
  )
  closeSync(log)
  let ready = false
  child.on('message', (said) => (ready ||= said === 'lab-ready'))
  try {
    for (const end = Date.now() + SERVER_MS; ;) {
      const silent = ready ? await serverSilence() : { code: 'not ready' }
      if (!silent) return child
      const ended = child.exitCode !== null || child.signalCode !== null
      if (ended || Date.now() > end)
        throw stopError(
          'server-down',
          `it ${ended ? `ended with ${causeOf({ signal: child.signalCode, status: child.exitCode })}` : 'was not ready in time'}: see server.log`,
          undefined,
          silent,
        )
      await sleep(1000, undefined, { signal: interrupted })
    }
  } catch (error) {
    child.kill()
    throw error
  }
}
/** Why the site does not answer, warm; nothing when it does. */
async function serverSilence(): Promise<unknown> {
  try {
    const response = await fetch(`http://127.0.0.1:${PORTS[5182]}/saude`, {
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return { code: `HTTP ${response.status}` }
    return (await response.text()).includes('aquecendo')
      ? { code: 'warming up' }
      : undefined
  } catch (error) {
    // Whoever asked says it, with the code of the connection or the timeout.
    return error
  }
}

function phoneAt(
  serial: string,
  plan: Plan,
  apks: string,
  checkout: string,
  out: string,
  interrupted: AbortSignal,
): Phone {
  const { app, profile } = plan
  const adb = (...args: string[]) =>
    execFileSync('adb', ['-s', serial, ...args], {
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 64 << 20,
      timeout: 120_000,
    })
  const shell = (command: string) => adb('shell', command).trim()
  // In one command, so that no dump is read twice or stays there.
  const screen = () => {
    try {
      const dump = adb(
        'exec-out',
        `rm -f ${DUMP}; uiautomator dump ${DUMP} >/dev/null 2>&1; cat ${DUMP} 2>/dev/null; rm -f ${DUMP}`,
      )
      if (dump.includes('<hierarchy')) return dump
      console.error('the screen was not read: no dump')
    } catch (error) {
      console.error('the screen was not read:', causeOf(error))
    }
    return undefined
  }
  const wait = (ms: number) => sleep(ms, undefined, { signal: interrupted })
  /** When the app was last started, by the phone's clock. */
  let since = 0
  const begin = () => (since = Number(shell('date +%s')) * 1000)
  const died = () => appDied(shell, app, since)
  const inFront = frontGuard(app).slice('guard '.length)
  const log = join(out, 'tool.log')
  const device = ['--serial', serial, '--package', app, '--profile', profile]
  const reversed: string[] = []
  let server: ChildProcess | undefined
  return {
    start: async () => {
      server = await startServer(plan, checkout, out, interrupted)
      for (const [port, here] of Object.entries(PORTS)) {
        adb('reverse', '--no-rebind', `tcp:${port}`, `tcp:${here}`)
        reversed.push(port)
      }
    },
    // In place, so the app keeps what it has. Its first opening compiles and
    // fills caches, and is not measured.
    install: async (arm: Arm) => {
      adb('install', '-r', join(apks, plan.builds[arm].apk))
      const path = shell(`pm path ${app}`).split('\n')[0]!.slice(8).trim()
      if (shell(`sha256sum ${path}`).split(' ')[0] !== plan.builds[arm].sha256)
        throw new Error(`the installed app is not build ${arm}`)
      begin()
      shell(`am force-stop ${app}; am start -W -n ${app}/${MAIN}`)
      for (const end = Date.now() + OPEN_MS; ; await wait(1000)) {
        const dump = screen()
        if (dump?.includes('resource-id="menu/you"')) break
        const face = dump?.includes('text="Quem vai assistir?"')
          ? findOnScreen(dump!, { words: profile })
          : undefined
        if (face) shell(`${inFront} && input tap ${face.x} ${face.y}`)
        if (Date.now() > end)
          throw stopError(
            missed(dump, app, died, 'page-not-open'),
            `Início of build ${arm}`,
          )
      }
      await wait(FIRST_OPENING_MS)
    },
    rehearse: async (places) => {
      const scroll =
        plan.scroll === undefined ? [] : ['--scroll', `${plan.scroll}`]
      await runPhoneTool(
        log,
        [
          'screen-rehearse',
          'pages',
          places,
          '--asks-who',
          ...scroll,
          ...device,
        ],
        interrupted,
      )
    },
    record: async (folder, places, arm) => {
      const silent = await serverSilence()
      if (silent) throw stopError('server-down', 'before it', undefined, silent)
      const pause = plan.pauses[arm]
      begin()
      await runPhoneTool(
        log,
        [
          'screen-record',
          'pages',
          folder,
          places,
          '--kinds',
          plan.kinds.join(','),
          ...(pause === undefined ? [] : ['--pause', `${pause}`]),
          ...device,
        ],
        interrupted,
      )
      console.log(new Date().toISOString(), 'recorded', folder)
    },
    screen,
    appDied: died,
    wait,
    evidence: async (folder) => {
      const keep = (name: string, read: () => string) => {
        try {
          writeFileSync(join(folder, name), read())
        } catch (error) {
          // The phone may be what stopped: the reason of the stop is kept.
          console.error(`${name} was not kept:`, causeOf(error))
        }
      }
      keep('logcat.txt', () =>
        adb('logcat', '-d', '-v', 'threadtime', '-t', '5000'),
      )
      keep('screen.xml', () => screen() ?? '')
      if (existsSync(join(out, 'server.log')))
        copyFileSync(join(out, 'server.log'), join(folder, 'server.log'))
    },
    release: async () => {
      server?.kill()
      for (const undo of [
        // Left running when the tool was cut: they would go on with the phone.
        () => shell(STOP_TOUCHER),
        () => shell(STOP_RECORDER),
        ...reversed.map(
          (port) => () => adb('reverse', '--remove', `tcp:${port}`),
        ),
        () => shell(`am force-stop ${app}`),
      ])
        try {
          undo()
        } catch (error) {
          // With the cable out there is nothing left to undo.
          console.error('the phone was not left as it was:', causeOf(error))
        }
      console.log(new Date().toISOString(), 'the phone is free')
    },
  }
}

/** Aborted by Ctrl-C and by what asks this process to end. The handler stays,
 * so a second Ctrl-C does not cut the release of the phone. */
function onInterrupt() {
  const stop = new AbortController()
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(name, () => stop.abort())
  return stop.signal
}
const sayStop = (stop: Stop) =>
  console.log(
    `STOPPED at ${stopText(stop)}\n${stop.next}\nOnly for this machine: ${stop.why}`,
  )

const EXIT = { passed: 0, failed: 1, unproven: 2 }
const [command, ...args] = process.argv.slice(2)
try {
  if (command === 'package' && args[0] && args[1]) {
    const blocks = readBlocks(option('--blocks'))
    console.log(writePackage(args[0], resolve(args[1]), blocks))
  } else if (command === 'check' && args[0]) {
    const { plan } = planAt(args[0])
    console.log('The plan is good:', plan.kinds.join(', '))
    if (args[1]) {
      if (!args[2]) throw new Error('check <plan.json> <out> <server checkout>')
      const server = await startServer(
        plan,
        resolve(args[2]),
        resolve(args[1]),
        onInterrupt(),
      )
      server.kill()
      console.log('The server answers.')
    }
  } else if (command === 'run' && args[0] && args[1] && args[2]) {
    const { plan, apks } = planAt(args[0])
    const out = resolve(args[1])
    const serial = option('--serial')
    const blocks = readBlocks(option('--blocks'))
    if (!serial) throw new Error('Say which device: --serial <serial>')
    const interrupted = onInterrupt()
    const checkout = resolve(args[2])
    const phone = phoneAt(serial, plan, apks, checkout, out, interrupted)
    const stop = await record(plan, out, phone, blocks, interrupted)
    if (stop) sayStop(stop)
    else
      console.log('Every recording is made. Now `finish`, without the phone.')
    process.exitCode = stop ? 4 : 0
  } else if (command === 'finish' && args[0] && args[1]) {
    const out = resolve(args[1])
    const plan = readPlan(JSON.parse(readFileSync(args[0], 'utf8')))
    const result = await finish(plan, out, (folder) =>
      runPhoneTool(join(out, 'tool.log'), [
        'screen-analyze',
        folder,
        '--keep-stills',
      ]),
    )
    console.log(verdictText(result))
    const verdicts = Object.values(result.answers).map((each) => each.verdict)
    const worst = (['failed', 'unproven'] as const).find((each) =>
      verdicts.includes(each),
    )
    if (result.stop) sayStop(result.stop)
    process.exitCode = result.stop ? 4 : EXIT[worst ?? 'passed']
  } else if (
    command === 'look' &&
    args[0] &&
    args[1] &&
    (args[3] === 'right' || args[3] === 'wrong') &&
    args[4]
  )
    decideLook(
      resolve(args[0]),
      args[1],
      Number(args[2]),
      args[3],
      args.slice(4).join(' '),
    )
  else
    throw new Error(
      'package | check | run | finish | look: see the top of this file',
    )
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 5
}
