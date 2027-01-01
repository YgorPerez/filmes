// A launch of a flow's timing (`flow-baselines.e2e.ts`, spec #4418): a page on
// the profile's network and processor, and the commands given on it, each with
// what came of it (`scripts/flow-timing.ts`), one JSON line per command.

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
import {
  flowAnswer,
  joinLooks,
  movedOf,
  touchPhases,
  type ClickTiming,
  type FlowSample,
  type FlowWanted,
  type TapTiming,
  type TouchArm,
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
  lastOf,
  rest,
  seenOf,
  type Heard,
} from './frame-probe'
import { endTrace, waitUntil, writeLines } from './timing-launch'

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
  Storage.prototype.clear = function () {
    for (const kept of Object.keys(this))
      if (kept !== heardIn) this.removeItem(kept)
  }
  const hear = ({ type, timeStamp, pointerType }: PointerEvent) => {
    // Sample before the driver's own synchronous storage work.
    const probe = window as ClickProbe
    if (type === 'pointerup' && pointerType === 'touch' && probe.finishClick)
      probe.upCapture = performance.timeOrigin + performance.now()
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

interface LaunchOptions<Look extends BaseLook, Arg> {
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
}

/** Hands out each look of the page as it is taken, into what this gives. */
async function hearLooks<Look>(page: Page, cdp: CDPSession) {
  const told: FlowSample<Look>[] = []
  await cdp.send('Runtime.enable')
  await cdp.send('Runtime.addBinding', { name: TOLD })
  cdp.on('Runtime.bindingCalled', ({ name, payload }) => {
    if (name === TOLD) told.push(JSON.parse(payload) as FlowSample<Look>)
  })
  await page.addInitScript(tellLooks, TOLD)
  return told
}

/** The page of a launch, on its network and processor, and what it wrote. */
async function openFlow<Look extends BaseLook, Arg>({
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
}: LaunchOptions<Look, Arg>) {
  const busy = cpuBusy()
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await before?.(page)
  await addFrameProbe(page, reader, rests, arg)
  await page.addInitScript(keepLooks, { key: PAST, heardIn: HEARD })
  if (
    by === 'touch' &&
    (line.flow.startsWith('vote-') ||
      isProfile(line.flow) ||
      isPlayer(line.flow))
  )
    await page.addInitScript(countTouches)
  const cdp: CDPSession = await context.newCDPSession(page)
  const told = crosses ? await hearLooks<Look>(page, cdp) : null
  await slowDown(cdp, line.project === 'mobile')
  return {
    browser,
    page,
    cdp,
    by,
    out,
    /** What each line starts with. */
    about: { ...line, traced, by },
    told,
    busy,
    lines: [] as object[],
    isFirst: true,
    tracing: false,
    load: {} as object,
    calm: { mean: Number.NaN, max: Number.NaN },
  }
}
interface Flow<Look> extends Omit<
  Awaited<ReturnType<typeof openFlow>>,
  'told'
> {
  /** The looks it handed out; null when its commands stay on one document. */
  readonly told: FlowSample<Look>[] | null
}

async function lookAt<Look>(page: Page) {
  const last = await lastOf<Look>(page)
  if (!last) throw new Error('the page drew nothing')
  return last
}

/** Opens `url` and says, from the start of its load, when it first painted,
 * when `target` could be used and when every picture in the window was
 * there. */
async function openAt(page: Page, url: string, target: Locator) {
  await page.goto(url, { waitUntil: 'commit' })
  return target.evaluate(async (node) => {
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
async function untilLook<Look>(
  page: Page,
  is: (now: Look) => boolean,
  limit = 40_000,
) {
  const end = Date.now() + limit
  for (;;) {
    const now = await lookAt<Look>(page)
    if (is(now)) return
    if (Date.now() > end) throw new Error(`never so: ${JSON.stringify(now)}`)
    await sleep(100)
  }
}

/** How even the frames of a page at rest are, with nothing to do. */
async function calmOf(page: Page) {
  await rest(page)
  await forget(page)
  await sleep(1000)
  const { samples } = await seenOf(page)
  const gaps = samples.slice(1).map(({ at }, i) => at - samples[i]!.at)
  return {
    mean: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
    max: Math.max(...gaps),
  }
}

/** What came of the commands `all`, asked again and again. */
function watch<Look extends BaseLook>(
  { page, told }: Flow<Look>,
  all: readonly Asked<Look>[],
  from: Onset | 'load',
) {
  // What an earlier reading saw stays: another document starts with none, and
  // the browser may open it before the one she leaves hands over its own.
  // Each reading takes only what is new, to weigh little on the page.
  let samples: FlowSample<Look>[] = []
  return async () => {
    const {
      samples: news,
      heard,
      cost,
    } = await seenOf<Look>(page, samples.at(-1)?.at)
    samples = told ? joinLooks(samples, news, told) : [...samples, ...news]
    const loaded =
      from === 'load'
        ? await page.evaluate(() => performance.timeOrigin).catch(() => 0)
        : 0
    const given = heard.filter(({ type }) => type === from)
    const answers = all.map(({ wanted }, nth) => {
      const at = loaded || given[nth]?.at
      return at === undefined
        ? null
        : { at, ...flowAnswer(samples, at, wanted) }
    })
    return { samples, cost, answers, heard }
  }
}

type ClickProbe = {
  touches?: number
  upCapture?: number
  finishClick?: () => TapTiming
}

const isPlayer = (flow: string) => flow === 'player' || flow.startsWith('play-')

export const isProfile = (flow: string): flow is 'profile' | TouchArm =>
  flow === 'profile' ||
  flow === 'first-touch' ||
  flow === 'second-touch' ||
  flow === 'touch-auto' ||
  flow === 'touch-manipulation'

function countTouches() {
  const probe = window as ClickProbe
  probe.touches = 0
  addEventListener(
    'pointerdown',
    ({ pointerType }) => {
      if (pointerType === 'touch') probe.touches = (probe.touches ?? 0) + 1
    },
    { capture: true, passive: true },
  )
}

/** One scripted tap. Keep the capture listener cheap and never retain a
 * target. Event Timing can omit short events, even at its lowest threshold. */
function observeClick() {
  const origin = performance.timeOrigin
  const probe = window as ClickProbe
  const before = probe.touches
  const width = innerWidth
  const scale = visualViewport?.scale ?? null
  let click: ClickTiming | null = null
  const capture = (event: MouseEvent) => {
    click = {
      at: origin + event.timeStamp,
      capture: origin + performance.now(),
      processingStart: null,
      processingEnd: null,
    }
  }
  const longTasks: TapTiming['longTasks'] =
    PerformanceObserver.supportedEntryTypes.includes('longtask') ? [] : null
  const record = (entries: PerformanceEntry[]) => {
    for (const entry of entries) {
      if (entry.entryType === 'longtask') {
        const start = origin + entry.startTime
        longTasks?.push([start, start + entry.duration])
        continue
      }
      if (
        !click ||
        entry.name !== 'click' ||
        origin + entry.startTime !== click.at
      )
        continue
      const timing = entry as PerformanceEventTiming
      click.processingStart = origin + timing.processingStart
      click.processingEnd = origin + timing.processingEnd
    }
  }
  const observer = new PerformanceObserver((list) => record(list.getEntries()))
  if (PerformanceObserver.supportedEntryTypes.includes('event')) {
    const options = { type: 'event', durationThreshold: 16 }
    observer.observe(options)
  }
  if (longTasks) observer.observe({ type: 'longtask' })
  addEventListener('click', capture, {
    once: true,
    passive: true,
    capture: true,
  })
  probe.finishClick = () => {
    const upCapture = probe.upCapture ?? null
    delete probe.upCapture
    removeEventListener('click', capture, true)
    record(observer.takeRecords())
    observer.disconnect()
    delete probe.finishClick
    const tap =
      before !== undefined && probe.touches === before + 1
        ? probe.touches
        : null
    return { click, tap, upCapture, width, scale, longTasks }
  }
}

/** Gives commands, waits for the outcome of the last and writes what came of
 * each. `from`: the event each starts with, or the load of a page. */
async function giveCommands<Look extends BaseLook>(
  flow: Flow<Look>,
  asked: (now: FlowSample<Look>) => readonly Asked<Look>[],
  give: () => Promise<unknown>,
  from: Onset | 'load' = flow.by === 'keyboard' ? 'keydown' : 'pointerdown',
) {
  const { page, told, about, busy, lines } = flow
  await forget(page)
  told?.splice(0)
  const all = asked(await lookAt<Look>(page))
  const command = all[0]?.name
  const tap =
    flow.by === 'touch' &&
    from === 'pointerdown' &&
    all.length === 1 &&
    ((about.flow.startsWith('vote-') && command === 'vote') ||
      (isProfile(about.flow) &&
        (command === 'settings' || command === 'account')) ||
      (isPlayer(about.flow) && (command === 'start' || command === 'show')))
  if (tap) await page.evaluate(observeClick)
  await give()
  const came = watch(flow, all, from)
  await waitUntil(
    NEVER_MS,
    async () => {
      const last = (await came()).answers.at(-1)
      return !!last && last.landed !== null
    },
    100,
  )
  await rest(page, NEVER_MS)
  const { samples, cost, answers, heard } = await came()
  const probe = tap
    ? await page
        .evaluate(() => (window as ClickProbe).finishClick?.() ?? null)
        .catch((error: unknown) => {
          // A document can leave during the read. Keep the command's verdict.
          console.warn(
            'Click timing read failed',
            error instanceof Error ? error.name : 'unknown',
          )
          return null
        })
    : null
  for (const [i, { name }] of all.entries()) {
    lines.push({
      ...about,
      name,
      ...(about.flow.startsWith('vote-') && { position: flow.isFirst ? 1 : 2 }),
      ...(tap && {
        touch: touchPhases(heard, probe, answers[i]?.taken ?? null),
      }),
      first: flow.isFirst,
      load: busy,
      frames: samples.length,
      drew: samples.map(({ at, moving }) => [at, moving]),
      cost,
      ...(i === 0 && { moved: movedOf(samples) }),
      ...(answers[i] ?? { taken: null, landed: null, unheard: true }),
    })
    flow.isFirst = false
  }
  return answers
}

/** Scrolls to `target` when it is out of the window, before any press. */
async function bring(target: Locator) {
  const moved = await target.evaluate((node) => {
    const { top, bottom } = node.getBoundingClientRect()
    if (top >= 64 && bottom <= innerHeight - 96) return false
    node.scrollIntoView({ block: 'center', behavior: 'instant' })
    return true
  })
  if (moved) await sleep(300)
  return moved
}

/** What the page's last save took on the network, from `since`. */
const savedSince = (page: Page, since: number) =>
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

const finger = (
  cdp: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
  x?: number,
  y?: number,
) =>
  cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: x === undefined || y === undefined ? [] : [{ x, y }],
  })

/** The finger or the mouse on a place of the page. */
type ReleaseTimer = (delay: number) => (() => void) | undefined
async function pressPlace<Look>(
  { page, cdp, by }: Flow<Look>,
  x: number,
  y: number,
  release?: ReleaseTimer,
) {
  if (by !== 'touch') return page.mouse.click(x, y, { delay: HOLD_MS })
  await finger(cdp, 'touchStart', x, y)
  const woke = release?.(HOLD_MS)
  await sleep(HOLD_MS)
  woke?.()
  await finger(cdp, 'touchEnd')
}

/** Ends the launch and writes its lines. */
async function closeFlow<Look>(flow: Flow<Look>) {
  const { browser, page, about, busy, calm, load, lines, out } = flow
  if (about.traced) {
    const { frames } = await endTrace(browser, page)
    lines.push({ ...about, name: 'trace', frames })
  }
  await page.context().close()
  lines.push({
    ...about,
    name: 'launch',
    calm,
    ready: load,
    busy: [busy, cpuBusy()],
  })
  writeLines(out, lines)
}

export async function openLaunch<Look extends BaseLook, Arg>(
  options: LaunchOptions<Look, Arg>,
) {
  const flow: Flow<Look> = await openFlow(options)
  const { browser, page, cdp, by, about, lines } = flow
  const until = (is: (now: Look) => boolean, limit?: number) =>
    untilLook(page, is, limit)
  /** Waits for `is` and for the page to rest, and says how calm it is. */
  async function ready(is: (now: Look) => boolean) {
    await until(is)
    flow.calm = await calmOf(page)
    if (about.traced && !flow.tracing)
      await browser.startTracing(page, { categories: CATEGORIES })
    flow.tracing = about.traced
  }
  const commands = (
    asked: (now: FlowSample<Look>) => readonly Asked<Look>[],
    give: () => Promise<unknown>,
  ) => giveCommands(flow, asked, give)
  const command = async (
    name: string,
    wanted: (now: FlowSample<Look>) => FlowWanted<Look>,
    give: () => Promise<unknown>,
    from?: Onset | 'load',
  ) => {
    const asked = (now: FlowSample<Look>) => [{ name, wanted: wanted(now) }]
    const [answer] = await giveCommands(flow, asked, give, from)
    return answer ?? null
  }
  return {
    page,
    by,
    look: () => lookAt<Look>(page),
    open: async (url: string, target: Locator) => {
      flow.load = await openAt(page, url, target)
    },
    ready,
    until,
    bring,
    command,
    commands,
    /** Presses `target` the way of this launch. */
    pressOn: (target: Locator) => press(page, cdp, target, by),
    pressAt: (x: number, y: number, release?: ReleaseTimer) =>
      pressPlace(flow, x, y, release),
    finger: (type: Parameters<typeof finger>[1], x?: number, y?: number) =>
      finger(cdp, type, x, y),
    key: (name: string) => page.keyboard.press(name, { delay: HOLD_MS }),
    saved: (since: number) => savedSince(page, since),
    /** A line of its own, that is no command. */
    note: (name: string, values: object) =>
      lines.push({ ...about, name, ...values }),
    close: () => closeFlow(flow),
  }
}
