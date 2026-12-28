// A launch of a flow's timing (`flow-baselines.e2e.ts`, spec #4418): a page on
// the profile's network and processor, and the commands given on it, each with
// what came of it (`scripts/flow-timing.ts`), one JSON line per command.

import { appendFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import type {
  Browser,
  BrowserContextOptions,
  CDPSession,
  Locator,
  Page,
} from '@playwright/test'
import { machineLoad } from '../../scripts/local-workers'
import { readTrace } from '../scripts/command-timing'
import {
  flowAnswer,
  type FlowSample,
  type FlowWanted,
} from '../scripts/flow-timing'
import {
  CATEGORIES,
  HOLD_MS,
  press,
  slowDown,
  type Input,
} from './command-launch'
import {
  addFrameProbe,
  forget,
  HEARD,
  rest,
  seenOf,
  type Heard,
} from './frame-probe'

/** What every flow's look has: `moving` changes while something moves. */
export interface BaseLook {
  readonly moving: string
}
export type Onset =
  | 'pointerdown'
  | 'pointermove'
  | 'keydown'
  | 'touchmove'
  | 'pointerup'

export interface Asked<Look> {
  readonly name: string
  readonly wanted: FlowWanted<Look>
}

const NEVER_MS = 10_000
const PAST = 'probe-past'
const TOLD = 'tellLook'

/** The looks at a page she left go with her to the next document, and the
 * first move of her mouse and the lift of her finger are heard as a press is:
 * a finger's `touchend` is lost with the element it began on. */
const keepLooks = ({ key, heardIn }: { key: string; heardIn: string }) => {
  const probe = () =>
    (window as unknown as { frameProbe: { samples: object[] } }).frameProbe
  const past = sessionStorage.getItem(key)
  sessionStorage.removeItem(key)
  if (past) probe().samples.unshift(...(JSON.parse(past) as object[]))
  addEventListener('pagehide', () =>
    sessionStorage.setItem(key, JSON.stringify(probe().samples)),
  )
  // The site empties the tab's storage as another profile opens.
  const clear = Storage.prototype.clear
  Storage.prototype.clear = function () {
    const heard = this.getItem(heardIn)
    clear.call(this)
    if (heard) this.setItem(heardIn, heard)
  }
  const hear = ({ type, timeStamp, pointerType }: PointerEvent) => {
    const heard = JSON.parse(sessionStorage.getItem(heardIn) ?? '[]') as Heard[]
    const moves = type === 'pointermove'
    if (moves !== (pointerType === 'mouse')) return
    if (moves && heard.some((one) => one.type === type)) return
    heard.push({ type, at: performance.timeOrigin + timeStamp })
    sessionStorage.setItem(heardIn, JSON.stringify(heard))
  }
  addEventListener('pointermove', hear, { capture: true, passive: true })
  addEventListener('pointerup', hear, { capture: true, passive: true })
}

/** Hands each look out as it is taken. */
const tellLooks = (name: string) => {
  const { samples } = (
    window as unknown as { frameProbe: { samples: object[] } }
  ).frameProbe
  const tell = (window as unknown as Record<string, (text: string) => void>)[
    name
  ]!
  samples.push = (...looks) => {
    for (const look of looks) tell(JSON.stringify(look))
    return Array.prototype.push.apply(samples, looks)
  }
}

/** Lighthouse's `computeBenchmarkIndex`: how fast the page's processor is. It
 * asks for 1,000 at least, before any slowing down. */
export const benchmarkIndex = (page: Page) =>
  page.evaluate(() => {
    const timed = (work: (turn: number) => void, least = 1) => {
      const start = Date.now()
      let turns = 0
      while (turns % least !== 0 || Date.now() - start < 500) work(turns++)
      return turns / 10 / ((Date.now() - start) / 1000)
    }
    const strings = timed(() => {
      let text = ''
      for (let i = 0; i < 10_000; i++) text += 'a'
      if (text.length === 1) throw new Error('never')
    })
    const [one, other] = [0, 1].map(() =>
      Array.from({ length: 100_000 }, (_, i) => i),
    ) as [number[], number[]]
    const copies = timed((turn) => {
      const [from, to] = turn % 2 === 0 ? [one, other] : [other, one]
      for (let i = 0; i < from.length; i++) to[i] = from[i]!
    }, 10)
    return Math.round((strings + copies) / 2)
  })

/** How much of the machine is at work, in %. */
export const cpuBusy = () =>
  Math.round((machineLoad() / availableParallelism()) * 100)

export async function openLaunch<Look extends BaseLook, Arg>({
  browser,
  context: options,
  line,
  by,
  traced,
  out,
  reader,
  rests,
  arg,
  before,
  crosses = false,
}: {
  browser: Browser
  context: BrowserContextOptions
  /** What each line of the launch says of it. */
  line: { flow: string; project: string; build: string; round: string }
  by: Input
  traced: boolean
  out: string
  reader: (arg: Arg) => () => Look
  rests: (now: Look, before: Look) => boolean
  arg: Arg
  /** What the page runs before any of its own code. */
  before?: (page: Page) => Promise<unknown>
  /** Whether a command opens another document: the last looks at the one she
   * leaves are lost with it, unless each is handed out at once. */
  crosses?: boolean
}) {
  const busy = cpuBusy()
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await before?.(page)
  await addFrameProbe(page, reader, rests, arg)
  await page.addInitScript(keepLooks, { key: PAST, heardIn: HEARD })
  const cdp: CDPSession = await context.newCDPSession(page)
  const told: FlowSample<Look>[] = []
  if (crosses) {
    await cdp.send('Runtime.enable')
    await cdp.send('Runtime.addBinding', { name: TOLD })
    cdp.on('Runtime.bindingCalled', ({ name, payload }) => {
      if (name === TOLD) told.push(JSON.parse(payload) as FlowSample<Look>)
    })
    await page.addInitScript(tellLooks, TOLD)
  }
  await slowDown(cdp, line.project === 'mobile')
  const lines: object[] = []
  const onset: Onset = by === 'keyboard' ? 'keydown' : 'pointerdown'
  let first = true
  let tracing = false
  let load: object = {}
  let calm = { mean: Number.NaN, max: Number.NaN }

  const look = async () => {
    const last = await page.evaluate(() =>
      (
        window as unknown as { frameProbe: { samples: object[] } }
      ).frameProbe.samples.at(-1),
    )
    if (!last) throw new Error('the page drew nothing')
    return last as FlowSample<Look>
  }
  /** Opens `url` and says, from the start of its load, when it first painted,
   * when `target` could be used and when every picture in the window was
   * there. */
  async function open(url: string, target: Locator) {
    await page.goto(url, { waitUntil: 'commit' })
    load = await target.evaluate(async (node) => {
      const frame = () =>
        new Promise<void>((done) => requestAnimationFrame(() => done()))
      let usable = 0
      for (;;) {
        const alive =
          !node.closest('form[inert]') &&
          Object.keys(node).some((name) => name.startsWith('__reactProps$'))
        if (!usable && alive) usable = performance.now()
        const whole = [...document.images].every((image) => {
          const { top, left } = image.getBoundingClientRect()
          return image.complete || top > innerHeight || left > innerWidth
        })
        if (usable && whole) break
        if (performance.now() > 60_000) throw new Error('never usable')
        await frame()
      }
      const [paint] = performance.getEntriesByName('first-contentful-paint')
      return { paint: paint?.startTime, usable, whole: performance.now() }
    })
  }
  /** Waits for a look that `is` so. */
  async function until(is: (now: Look) => boolean, limit = 40_000) {
    const end = Date.now() + limit
    for (;;) {
      const now = await look()
      if (is(now)) return
      if (Date.now() > end) throw new Error(`never so: ${JSON.stringify(now)}`)
      await sleep(100)
    }
  }
  /** Waits for `ready`, for the page to rest, and says how even its frames
   * are with nothing to do. */
  async function ready(is: (now: Look) => boolean) {
    await until(is)
    await rest(page)
    await forget(page)
    await sleep(1000)
    const { samples } = await seenOf<Look>(page)
    const gaps = samples.slice(1).map(({ at }, i) => at - samples[i]!.at)
    calm = {
      mean: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
      max: Math.max(...gaps),
    }
    if (traced && !tracing)
      await browser.startTracing(page, { categories: CATEGORIES })
    tracing = traced
  }

  /** Gives commands, waits for the outcome of the last and writes what came
   * of each. `from`: the event each starts with, or the load of a page. */
  async function commands(
    asked: (now: FlowSample<Look>) => readonly Asked<Look>[],
    give: () => Promise<unknown>,
    from: Onset | 'load' = onset,
  ) {
    await forget(page)
    told.length = 0
    const all = asked(await look())
    await give()
    // What an earlier reading saw stays: another document starts with none, and
    // the browser may open it before the one she leaves hands over its own.
    // Each reading takes only what is new, to weigh little on the page.
    const samples: FlowSample<Look>[] = []
    const came = async () => {
      const since = samples.at(-1)?.at
      const { samples: now, heard, cost } = await seenOf<Look>(page, since)
      if (crosses) {
        const from = samples[0]?.at ?? now[0]?.at ?? 0
        const all = [...samples, ...now, ...told].filter(({ at }) => at >= from)
        const each = new Map(all.map((one) => [one.at, one]))
        samples.splice(0, Infinity, ...each.values())
        samples.sort((a, b) => a.at - b.at)
      } else samples.push(...now)
      const loaded =
        from === 'load'
          ? await page.evaluate(() => performance.timeOrigin).catch(() => 0)
          : 0
      const answers = all.map(({ wanted }, nth) => {
        const at = loaded || heard.filter(({ type }) => type === from)[nth]?.at
        return at === undefined
          ? null
          : { at, ...flowAnswer(samples, at, wanted) }
      })
      return { cost, answers }
    }
    const end = Date.now() + NEVER_MS
    while ((await came()).answers.at(-1)?.landed == null && Date.now() < end)
      await sleep(100)
    await rest(page, NEVER_MS)
    const { cost, answers } = await came()
    const moved: [number, number][] = []
    for (const [i, { at, moving }] of samples.entries()) {
      const last = samples[i - 1]
      if (!last || last.moving === moving) continue
      const span = moved.at(-1)
      if (span?.[1] === last.at) span[1] = at
      else moved.push([last.at, at])
    }
    for (const [i, { name }] of all.entries()) {
      lines.push({
        ...line,
        traced,
        by,
        name,
        first,
        load: busy,
        frames: samples.length,
        cost,
        ...(i === 0 && { moved }),
        ...(answers[i] ?? { taken: null, landed: null, unheard: true }),
      })
      first = false
    }
    return answers
  }
  const command = async (
    name: string,
    wanted: (now: FlowSample<Look>) => FlowWanted<Look>,
    give: () => Promise<unknown>,
    from?: Onset | 'load',
  ) =>
    (await commands((now) => [{ name, wanted: wanted(now) }], give, from))[0] ??
    null

  /** Scrolls to `target` when it is out of the window, before any press. */
  async function bring(target: Locator) {
    const moved = await target.evaluate((node) => {
      const { top, bottom } = node.getBoundingClientRect()
      if (top >= 64 && bottom <= innerHeight - 96) return false
      node.scrollIntoView({ block: 'center', behavior: 'instant' })
      return true
    })
    if (moved) await sleep(300)
  }
  /** Presses `target` the way of this launch. */
  const pressOn = (target: Locator) => press(page, cdp, target, by)
  const key = (name: string) => page.keyboard.press(name, { delay: HOLD_MS })
  /** The finger or the mouse on a place of the page. */
  async function pressAt(x: number, y: number) {
    if (by !== 'touch') return page.mouse.click(x, y, { delay: HOLD_MS })
    await finger('touchStart', x, y)
    await sleep(HOLD_MS)
    await finger('touchEnd')
  }
  const finger = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    x?: number,
    y?: number,
  ) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined || y === undefined ? [] : [{ x, y }],
    })

  async function close() {
    if (traced) {
      const at = await page.evaluate(
        () =>
          performance.timeOrigin + performance.mark('command-clock').startTime,
      )
      const { traceEvents } = JSON.parse(
        String(await browser.stopTracing()),
      ) as { traceEvents: Parameters<typeof readTrace>[0] }
      const { frames } = readTrace(traceEvents, { name: 'command-clock', at })
      lines.push({ ...line, traced, by, name: 'trace', frames })
    }
    await context.close()
    lines.push({
      ...line,
      traced,
      by,
      name: 'launch',
      calm,
      ready: load,
      busy: [busy, cpuBusy()],
    })
    appendFileSync(out, lines.map((one) => JSON.stringify(one) + '\n').join(''))
  }
  /** What the page's last save took on the network, from `since`. */
  const saved = (since: number) =>
    page.evaluate((from) => {
      const sent = (
        performance.getEntriesByType(
          'resource',
        ) as unknown as PerformanceResourceTiming[]
      ).find(
        ({ name, startTime }) =>
          performance.timeOrigin + startTime >= from &&
          name.includes('/_serverFn/') &&
          // A read has what it asks for in its address.
          !name.includes('?'),
      )
      const at = (time: number) => performance.timeOrigin + time - from
      return sent
        ? { sent: at(sent.startTime), came: at(sent.responseEnd) }
        : null
    }, since)
  /** A line of its own, that is no command. */
  const note = (name: string, values: object) =>
    lines.push({ ...line, traced, by, name, ...values })

  return {
    page,
    look,
    open,
    ready,
    until,
    bring,
    command,
    commands,
    pressOn,
    pressAt,
    finger,
    key,
    saved,
    note,
    close,
  }
}
