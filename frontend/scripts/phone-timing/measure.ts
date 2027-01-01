// How long the site takes to answer a finger on a real phone (#4418): the
// touch launches of `e2e/flow-baselines`, `e2e/search-results` and
// `e2e/long-lists`, with their own timing code, on the phone's Chrome.
//
//   node measure.mjs --out <file> [--rounds 2]      the next rounds not done yet
//   node measure.mjs --only first-touch --out <separate file>   paired You to Settings
//   node measure.mjs --only touch-policy --next --out <separate file>   native vs manipulation
//   node measure.mjs --only first-touch --next --out <same file>   one attempt per keeper check
//   PHONE_BUILD=<sha> node measure.mjs --only play-first --next --expect-action auto --out <one file per build>
//   node measure.mjs --only play-touch --next --out <separate file>   Play policy and tap order
//   PHONE_BUILD=<sha> node measure.mjs --only vote-touch --next --out <one new log per series>
// Independent pairs on slow, eight turns, one invocation per arm.
// Keep PHONE_BUILD, host, driver and a private absolute OUT fixed. Start in an
// empty directory. Never import earlier logs or replay a failed attempt.
//   node measure.mjs --only vote-pairs --out OUT --pair-start
// For two shipped policies use --only vote-build-pairs throughout instead.
// Pin PHONE_BUILD_A (auto) and PHONE_BUILD_B (manipulation) to distinct full
// commit SHAs. Set PHONE_BUILD to the served SHA for each arm and its cleanup.
// Start with A. Follow next.flow in OUT.pairs, including after a skipped arm.
// After each arm, including the last, keep OUT, OUT.pairs, markers and cache.
// The keeper must verify the tab closed, ports restored and private servers
// stopped. Only after successful cleanup, confirm the printed log digest.
//   node measure.mjs --only vote-pairs --out OUT --pair-clean SHA256
// This offline step dispatches nothing. Pause here. Before another arm check
// clean=true, active=null and next in OUT.pairs, renew the lease and restart
// the fixture. Stop on any mismatch, missing receipt or uncertain cleanup.
//   node measure.mjs --only vote-pairs --out OUT --next
// A cadence miss consumes the whole pair. Report every invalid pair and skip.
//   node measure.mjs --out <file> --undo            only takes the ports back
//
// `servers.mjs` answers on this machine. The phone reaches it by `adb
// reverse`, made here through the keeper's open session and undone at the end.

// --only vote-gestures uses the same receipts, with pinned A/B and AB, BA.
// Run one arm per lease with PHONE_BUILD set to the served commit. Keep
// one bundle and one synthetic fixture across all four arms. OUT.pairs
// lists comparable cells. Never replace a miss or resume a partial arm.
import './env'
import { createHash } from 'node:crypto'
import { builds } from './gestures'
import { execFile } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs, promisify } from 'node:util'
import { PhoneBrowser, type Network } from './browser'
import { troubles } from './support'
import { pairs } from './vote-pairs'
import { OUT } from './env'
import {
  gestureLaunch,
  playerLaunch,
  playTouchLaunch,
  profileLaunch,
  firstTouchLaunch,
  settingsLaunch,
  voteLaunch,
  voteTouchLaunch,
} from '../../e2e/flow-baselines.e2e'
import { nameOf, plan, ROUNDS, type Turn, type Flow } from './plan'
import { benchmarkIndex, isProfile } from '../../e2e/flow-launch'
import { findAll, launch as searchLaunch } from '../../e2e/search-results.e2e'
import {
  explore,
  launch as listLaunch,
  openPage as openList,
  wholeList,
} from '../../e2e/long-lists.e2e'

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    rounds: { type: 'string', default: '2' },
    undo: { type: 'boolean', default: false },
    device: { type: 'string', default: 'redmi' },
    /** A computer's Chrome, to try the script: its DevTools' address. */
    devtools: { type: 'string' },
    'pair-start': { type: 'boolean' },
    'pair-clean': { type: 'string' },
    next: { type: 'boolean', default: false },
    only: { type: 'string' },
    'expect-action': { type: 'string' },
    fast: { type: 'boolean', default: false },
  },
})
const gestures = values.only === 'vote-gestures'
const PORTS = { flows: 18180, lists: 18181, clips: 18182, pictures: 18183 }
const DEVTOOLS = 18189
const CHROME = 'com.android.chrome'
const LAUNCH_MS = 150_000
const run = promisify(execFile)
/** One adb command, in the keeper's session of the phone. */
async function adb(...args: string[]) {
  const { stdout } = await run(
    process.env.DEVQ ?? 'devq',
    ['session', 'exec', values.device, '--', 'adb', ...args],
    { windowsHide: true, timeout: 30_000 },
  )
  return stdout.trim()
}
const write = (line: object) =>
  appendFileSync(
    OUT,
    `${JSON.stringify({ when: new Date().toISOString(), ...line })}\n`,
  )
const say = (text: string) =>
  console.log(`${new Date().toISOString().slice(11, 19)} ${text}`)

interface Account {
  readonly cookies: { name: string; value: string }[]
}
const read = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, name), 'utf8')) as Partial<
    Record<Flow, Account>
  >
const accounts = {
  ...read('accounts-flows.json'),
  ...read('accounts-lists.json'),
} as Record<Flow, Account & { links?: string[]; casa?: any }>

async function serversAnswer() {
  for (const port of [PORTS.flows, PORTS.lists]) {
    const body = await fetch(`http://127.0.0.1:${port}/saude`).then(
      (answer) => (answer.ok ? answer.text() : `status ${answer.status}`),
      (error: Error) => `no answer (${error.message})`,
    )
    if (
      body.startsWith('status') ||
      body.startsWith('no answer') ||
      body.includes('aquecendo')
    )
      throw new Error(
        `the server on 127.0.0.1:${port} is not ready: ${body.slice(0, 80)}`,
      )
  }
}

async function undoPorts() {
  for (const port of Object.values(PORTS))
    await adb('reverse', '--remove', `tcp:${port}`).catch(() => {})
  await adb('forward', '--remove', `tcp:${DEVTOOLS}`).catch(() => {})
}

/** The phone as it is now: what heats it or slows its screen changes the
 * numbers. */
async function phone() {
  if (values.devtools) return {}
  const [battery, display, thermal, version] = await Promise.all([
    adb('shell', 'dumpsys battery | grep -E "temperature|level|powered"'),
    adb(
      'shell',
      'dumpsys display | grep -m1 -oE "renderFrameRate [0-9.]+|refreshRate=[0-9.]+|fps=[0-9.]+"',
    ).catch(() => ''),
    adb('shell', 'dumpsys thermalservice | grep -m1 "Thermal Status"').catch(
      () => '',
    ),
    adb('shell', `dumpsys package ${CHROME} | grep -m1 versionName`).catch(
      () => '',
    ),
  ])
  return {
    battery: battery.replace(/\s+/gu, ' '),
    display,
    thermal,
    version: version.trim(),
  }
}

async function connect() {
  if (values.devtools) return values.devtools
  await undoPorts()
  for (const port of Object.values(PORTS))
    await adb('reverse', `tcp:${port}`, `tcp:${port}`)
  await adb(
    'shell',
    `am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p ${CHROME}`,
  )
  await adb(
    'forward',
    `tcp:${DEVTOOLS}`,
    'localabstract:chrome_devtools_remote',
  )
  const address = `http://127.0.0.1:${DEVTOOLS}`
  for (let tries = 0; tries < 20; tries++) {
    if (
      await fetch(`${address}/json/version`).then(
        (answer) => answer.ok,
        () => false,
      )
    )
      return address
    await sleep(500)
  }
  throw new Error("Chrome's DevTools did not answer")
}

let tries = 0
/** A site of its own for each launch, also when it is tried again. */
const originOf = (name: string, port: number) =>
  `http://${name}-${process.pid}-${tries++}.localhost:${port}`

async function main(pair?: NonNullable<ReturnType<typeof pairs>>) {
  const { now, attempts, identity } = pair
    ? {
        now: [[pair.turn]],
        attempts: 1,
        identity: { build: pair.build },
      }
    : plan(OUT, values, process.env.PHONE_BUILD)
  if (!now.length) return say('nothing left to do')
  await serversAnswer()
  const devtools = await connect()
  const browser = new PhoneBrowser({
    devtools,
    pictures: `http://localhost:${PORTS.pictures}`,
    emulate: values.devtools !== undefined,
    strictCleanup: gestures,
  })
  const optionsOf = (flow: Flow, network: Network, origin: string) => ({
    origin,
    network,
    cookies:
      accounts[
        flow.startsWith('vote-')
          ? 'votes'
          : isProfile(flow)
            ? 'profile'
            : flow.startsWith('play-')
              ? 'player'
              : flow
      ].cookies,
  })
  try {
    const initial = await phone()
    write({ name: 'phone', ...initial })

    // Not timed: how fast the phone is, whether a tap falls where it is
    // sent, and what the search and the list hold on its screen.
    const warm = originOf('warm', PORTS.flows)
    const page = await (
      await browser.newContext(optionsOf('search', 'fast', warm))
    ).newPage()
    await page.goto(`${warm}/explorar`)
    await page.waitForSelector('nav a[data-tab]')
    const speed = await benchmarkIndex(page as never)
    const screen = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      ratio: devicePixelRatio,
      agent: navigator.userAgent.replace(/^.*Chrome\//u, 'Chrome/'),
    }))
    await page.evaluate(() => {
      for (const type of ['pointerdown', 'touchstart', 'touchend', 'click'])
        addEventListener(
          type,
          (event: any) => {
            event.stopImmediatePropagation()
            event.preventDefault()
            if (type === 'pointerdown')
              (window as any).tapped = [event.clientX, event.clientY]
          },
          { capture: true, passive: false },
        )
    })
    await page.tab.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 120, y: 300 }],
    })
    await sleep(50)
    await page.tab.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    })
    await sleep(500)
    const tapped = await page.evaluate(() => (window as any).tapped)
    let fingerprint: string | undefined
    if (gestures) {
      const serial = await adb('get-serialno')
      if (
        !serial ||
        serial === 'unknown' ||
        !('version' in initial) ||
        !initial.version
      )
        throw new Error('Missing phone identity')
      fingerprint = createHash('sha256')
        .update(readFileSync(import.meta.filename))
        .update(JSON.stringify([serial, initial.version, screen]))
        .digest('hex')
      if (pair?.identity && pair.identity !== fingerprint)
        throw new Error('Gesture environment changed')
    }
    write({ name: 'screen', speed, screen, tapped, identity: fingerprint })
    if (
      !tapped ||
      Math.abs(tapped[0] - 120) > 2 ||
      Math.abs(tapped[1] - 300) > 2
    )
      throw new Error(`a tap at 120, 300 fell at ${JSON.stringify(tapped)}`)
    await browser.sweep()

    const stageOf = (origin: string, flow: Flow, network: Network) =>
      ({
        origin,
        chrome: browser,
        context: { ...optionsOf(flow, network, origin), viewport: screen },
        project: 'mobile',
      }) as never
    const flowsNow = new Set(now.flat().map(({ flow }) => flow))
    // Read once for all the rounds of a file, on the same screen.
    const cache = `${OUT}.${screen.width}x${screen.height}.json`
    const kept = existsSync(cache)
      ? (JSON.parse(readFileSync(cache, 'utf8')) as {
          titles?: Awaited<ReturnType<typeof wholeList>>
          found?: {
            lists: [string, string[]][]
            names: [string, string][]
            files: Record<string, string>
          }
        })
      : {}
    let found: Awaited<ReturnType<typeof findAll>> | null = kept.found
      ? {
          lists: new Map(kept.found.lists),
          names: new Map(kept.found.names),
          files: kept.found.files,
        }
      : null
    if (flowsNow.has('search') && !found)
      found = await findAll(
        stageOf(originOf('find', PORTS.flows), 'search', 'fast'),
      )
    await browser.sweep()
    let titles: Awaited<ReturnType<typeof wholeList>> = kept.titles ?? []
    if (flowsNow.has('lists') && !titles.length) {
      const origin = originOf('whole', PORTS.lists)
      const all = await openList(stageOf(origin, 'lists', 'fast'))
      await explore(all, origin)
      titles = await wholeList(all, Infinity)
      await browser.sweep()
    }
    writeFileSync(
      cache,
      JSON.stringify({
        titles,
        ...(found && {
          found: {
            lists: [...found.lists],
            names: [...found.names],
            files: found.files,
          },
        }),
      }),
    )
    write({
      name: 'found',
      titles: titles.length,
      troubles: troubles.splice(0),
    })

    const launch = (
      { flow, network, turn }: Turn,
      attempt: number,
      signal: AbortSignal,
    ) => {
      const origin = originOf(
        `${flow}-${network}-${turn}` + (pair ? `-${pair.nonce}` : ''),
        flow === 'lists' ? PORTS.lists : PORTS.flows,
      )
      const line = {
        flow,
        project: 'mobile',
        build: pair?.build ?? process.env.PHONE_BUILD ?? 'spec',
        round: `${network}-${turn}`,
        speed,
      }
      process.env.E2E_SEARCH_BUILD = line.round
      process.env.E2E_LISTS_BUILD = line.round
      const times = {
        origin,
        shared: async (by: 'touch') => ({
          browser,
          context: optionsOf(flow, network, origin),
          line,
          by,
          traced: false,
          out: OUT,
        }),
      } as never
      const stage = stageOf(origin, flow, network)
      switch (flow) {
        case 'settings':
          return settingsLaunch(times, 'touch')
        case 'play-first': {
          const action =
            values['expect-action'] === 'auto' ? 'auto' : 'manipulation'
          return playTouchLaunch(times, false, { expected: action }).then<void>(
            () => undefined,
          )
        }
        case 'play-auto-1':
        case 'play-auto-2':
        case 'play-manipulation-1':
        case 'play-manipulation-2':
          return playTouchLaunch(
            times,
            flow.endsWith('-2'),
            flow.startsWith('play-manipulation'),
          ).then<void>(() => undefined)
        case 'player':
          return playerLaunch(times, 'touch')
        case 'first-touch':
        case 'second-touch':
        case 'touch-auto':
        case 'touch-manipulation':
          return firstTouchLaunch(
            times,
            accounts.profile.casa,
            flow,
          ).then<void>(() => undefined)
        case 'profile':
          return profileLaunch(times, accounts.profile.casa, 'touch')
        case 'vote-auto':
        case 'vote-manipulation':
          if (gestures && pair?.policy)
            return gestureLaunch(
              times,
              new URL(accounts.votes.links![turn]!, origin),
              pair.policy,
              signal,
            )
          // Both positive votes stay local. Same synthetic deck, fresh origin.
          return voteTouchLaunch(
            times,
            new URL(accounts.votes.links![turn]!, origin),
            pair?.policy ?? flow === 'vote-manipulation',
            !!pair,
          ).then<void>(() => undefined)
        case 'votes': {
          // Each link's votes are given once: 8 slow, 4 fast, and as many again.
          const links = accounts.votes.links!
          const nth =
            turn + (network === 'fast' ? ROUNDS.slow : 0) + attempt * 12
          return voteLaunch(times, new URL(links[nth]!, origin), 'touch')
        }
        case 'search':
          return searchLaunch(stage, found!, 'touch')
        case 'lists':
          return listLaunch(stage, titles, 'touch')
      }
    }

    for (const round of now) {
      for (const one of round) {
        const name = nameOf(one)
        for (let attempt = 0; attempt < attempts; attempt++) {
          const voting = one.flow.startsWith('vote-')
          // Keep each marker alongside its log. Even concurrent keepers
          // that selected the same arm cannot both dispatch its first tap.
          if (voting && !pair)
            writeFileSync(OUT + '.' + name, '', { flag: 'wx' })
          write({
            name: 'begin',
            launch: name,
            attempt,
            ...(voting && identity),
          })
          const from = Date.now()
          const limit = new AbortController()
          const error = await Promise.race([
            launch(one, attempt, limit.signal).then(
              () => null,
              (error: Error) =>
                voting ? new Error('Vote check failed') : error,
            ),
            sleep(
              gestures ? 3 * LAUNCH_MS : LAUNCH_MS,
              new Error('took too long'),
              {
                signal: limit.signal,
              },
            ).catch(() => null),
          ])
          limit.abort()
          await browser.sweep()
          write({
            name: error ? 'failed' : 'done',
            launch: name,
            attempt,
            ...identity,
            took: Date.now() - from,
            troubles: troubles.splice(0),
            requests: voting ? browser.requests.length : browser.requests,
            ...(error && { error: error.message.slice(0, 400) }),
          })
          say(
            `${name} ${error ? `failed: ${error.message.slice(0, 160)}` : 'done'} (${Math.round((Date.now() - from) / 1000)} s)`,
          )
          if (!error) break
        }
      }
    }
    write({ name: 'phone', ...(await phone()) })
    if (!pair)
      say(
        `rounds left: ${plan(OUT, values, process.env.PHONE_BUILD).remaining}`,
      )
  } finally {
    try {
      await browser.sweep()
    } finally {
      if (!values.devtools) await undoPorts()
    }
  }
}

if (values.undo) await undoPorts()
else if (
  gestures ||
  values.only === 'vote-pairs' ||
  values.only === 'vote-build-pairs'
) {
  const build = process.env.PHONE_BUILD
  const token = values['pair-clean']
  if (
    (gestures &&
      (values.device !== 'redmi' || values.devtools !== undefined)) ||
    !build ||
    !values.out ||
    resolve(values.out) !== OUT ||
    values.fast ||
    values['expect-action'] !== undefined ||
    [values['pair-start'], values.next, token !== undefined].filter(Boolean)
      .length !== 1
  )
    throw new Error(
      'Use PHONE_BUILD, --out and exactly one of --pair-start, --next or --pair-clean SHA256',
    )
  const pair = pairs(
    OUT,
    gestures
      ? builds
      : values.only === 'vote-build-pairs'
        ? {
            auto: process.env.PHONE_BUILD_A ?? '',
            manipulation: process.env.PHONE_BUILD_B ?? '',
          }
        : build,
    values.next ? 'next' : values['pair-start'] ? 'start' : 'clean',
    token,
    build,
    gestures,
  )
  if (pair) {
    await main(pair)
    say('Verify cleanup before --pair-clean ' + pair.finish())
  }
} else if (values['pair-start'] || values['pair-clean'] !== undefined)
  throw new Error('Expected --only vote-pairs or vote-build-pairs')
else await main()
// No `process.exit`: on Windows, Node 24 fails an assertion when it ends right
// after a `fetch`, and a good run would look like a failed one.
