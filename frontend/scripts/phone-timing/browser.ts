// The little of Playwright that the timings of `e2e/` use, over the DevTools
// protocol of one tab: Playwright itself would attach to every tab of the
// phone's Chrome, and these runs touch only the tabs they open.

import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import type { VoteClock } from '../vote-timing'

type Json = Record<string, unknown>
type Handler = (event: any) => void

/** Which network a launch is on; `slow` is Lighthouse's phone (#4418). */
export const NETWORKS = {
  slow: { latency: 150, kbps: 1638.4 },
  fast: { latency: 0, kbps: 0 },
} as const
export type Network = keyof typeof NETWORKS

interface Options {
  readonly strictCleanup?: boolean
  /** Where the DevTools of the browser answer. */
  readonly devtools: string
  /** Where the pictures of the titles are. */
  readonly pictures: string
  /** A phone's screen on a computer's Chrome, to try the script out. */
  readonly emulate: boolean
}

class CommandRejected extends Error {}

const TIMEOUT = 10_000

async function request(devtools: string, path: string) {
  const response = await fetch(devtools + path, {
    signal: AbortSignal.timeout(TIMEOUT),
    redirect: 'error',
  }).catch(() => {
    throw new Error('DevTools unavailable or timed out')
  })
  if (!response.ok) throw new Error(`DevTools HTTP ${response.status}`)
  return response
}

async function metadata(devtools: string, path: string) {
  return (await request(devtools, path)).json().catch(() => {
    throw new Error('invalid DevTools response')
  })
}

async function closeTarget(devtools: string, id: string) {
  await request(devtools, '/json/close/' + id)
}

const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]+$/u.test(id)

/** One tab's protocol. */
class Tab {
  voteClock?: VoteClock
  private next = 1
  private readonly waiting = new Map<
    number,
    { done: (value: any) => void; fail: (error: Error) => void }
  >()
  private readonly handlers = new Map<string, Handler[]>()
  network: Network = 'slow'

  private constructor(
    private readonly socket: WebSocket,
    readonly id: string,
  ) {
    socket.onmessage = ({ data }) => {
      const { id, result, error, method, params } = JSON.parse(
        String(data),
      ) as {
        id: number
        result?: unknown
        error?: { code: number }
        method?: string
        params?: Json
      }
      if (method) {
        for (const handle of this.handlers.get(method) ?? []) handle(params)
        return
      }
      const one = this.waiting.get(id)
      this.waiting.delete(id)
      if (error)
        one?.fail(
          new CommandRejected(
            `DevTools command rejected (${Number(error.code)})`,
          ),
        )
      else one?.done(result)
    }
    socket.onclose = () => {
      for (const { fail } of this.waiting.values())
        fail(new Error('the tab closed'))
      this.waiting.clear()
    }
  }

  private static async connect(url: string, id: string) {
    const socket = new WebSocket(url)
    try {
      await new Promise<void>((done, fail) => {
        const timer = setTimeout(
          () => fail(new Error('DevTools socket timed out')),
          TIMEOUT,
        )
        socket.onopen = () => {
          clearTimeout(timer)
          done()
        }
        socket.onerror = socket.onclose = () => {
          clearTimeout(timer)
          fail(new Error('DevTools socket unavailable'))
        }
      })
      return new Tab(socket, id)
    } catch (error) {
      socket.close()
      throw error
    }
  }

  static async open(devtools: string) {
    // Android implements Target.createTarget separately from HTTP /json/new.
    const version = (await metadata(devtools, '/json/version')) as Json
    const webSocketDebuggerUrl = version?.webSocketDebuggerUrl
    const base = new URL(devtools)
    base.protocol = 'ws:'
    if (
      typeof webSocketDebuggerUrl !== 'string' ||
      !webSocketDebuggerUrl.startsWith(base.origin + '/devtools/browser')
    )
      throw new Error('invalid browser socket')
    const browser = await Tab.connect(webSocketDebuggerUrl, '')
    const url = 'http://127.0.0.1:18180/saude?probe=' + randomUUID()
    let id: string | undefined
    try {
      const result = await browser.raw('Target.createTarget', { url })
      if (!validId(result?.targetId)) throw new Error('missing new target id')
      const targetId: string = result.targetId
      id = targetId
      return await Tab.connect(
        base.origin + '/devtools/page/' + targetId,
        targetId,
      )
    } catch (error) {
      // A lost reply can leave a new tab without giving us its id. Only
      // recover an exact, unique match for this call's random marker.
      if (!id && !(error instanceof CommandRejected)) {
        const targets = await metadata(devtools, '/json/list')
        if (!Array.isArray(targets)) throw new Error('invalid target list')
        const matches = (targets as Json[]).filter(
          (target: Json) => target?.type === 'page' && target.url === url,
        )
        const match = matches[0]?.id
        if (matches.length === 1 && validId(match)) id = match
      }
      if (id) await closeTarget(devtools, id)
      throw error
    } finally {
      browser.close()
    }
  }

  raw(method: string, params: Json = {}): Promise<any> {
    if (this.socket.readyState !== WebSocket.OPEN)
      return Promise.reject(new Error('the tab closed'))
    const id = this.next++
    return new Promise((done, fail) => {
      const timer = setTimeout(
        () => {
          this.waiting.delete(id)
          fail(new Error(`DevTools timeout: ${method}`))
        },
        method === 'Runtime.evaluate' ? 45_000 : TIMEOUT,
      )
      const reply =
        method === 'Input.dispatchTouchEvent'
          ? this.voteClock?.send(params.type)
          : undefined
      this.waiting.set(id, {
        done(value) {
          reply?.(true)
          clearTimeout(timer)
          done(value)
        },
        fail(error) {
          reply?.(false)
          clearTimeout(timer)
          fail(error)
        },
      })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  /** As the timings send it, but for what a real phone has of its own: its
   * processor is never slowed, and a finger moves by the clock here, without
   * waiting for the phone to say it felt it. */
  send(method: string, params: Json = {}): Promise<any> {
    if (method === 'Emulation.setCPUThrottlingRate') return Promise.resolve()
    if (method === 'Network.emulateNetworkConditions') {
      const { latency, kbps } = NETWORKS[this.network]
      const bytes = kbps ? (kbps * 1024) / 8 : -1
      return this.raw(method, {
        offline: false,
        latency,
        downloadThroughput: bytes,
        uploadThroughput: bytes,
      })
    }
    const answer = this.raw(method, params)
    if (method !== 'Input.dispatchTouchEvent') return answer
    answer.catch(() => {})
    return Promise.resolve()
  }

  on(method: string, handle: Handler) {
    this.handlers.set(method, [...(this.handlers.get(method) ?? []), handle])
  }

  close() {
    this.socket.close()
  }
}

type Step =
  | { css: string }
  | { role: string; name?: string; pattern?: [string, string]; exact: boolean }
  | { visible: true }
  | { first: true }

/** Runs in the page: what the steps of a locator find. */
const findAll = (steps: any[]): Element[] => {
  const ROLES: Record<string, string> = {
    button: 'button, [role=button]',
    link: 'a[href], [role=link]',
    checkbox: 'input[type=checkbox], [role=checkbox]',
    searchbox: 'input[type=search], [role=searchbox]',
    dialog: 'dialog[open], [role=dialog]',
    navigation: 'nav, [role=navigation]',
    heading: 'h1, h2, h3, [role=heading]',
  }
  const visible = (one: Element) =>
    one.checkVisibility({ visibilityProperty: true })
  const clean = (text: string | null | undefined) =>
    (text ?? '').replace(/\s+/gu, ' ').trim()
  /** What a screen reader says of it: no drawn initial, no icon. */
  const spoken = (one: Element) => {
    const copy = one.cloneNode(true) as Element
    for (const mute of copy.querySelectorAll('[aria-hidden=true]'))
      mute.remove()
    return copy.textContent
  }
  const nameOf = (one: Element) => {
    const by = one.getAttribute('aria-labelledby')
    if (by)
      return clean(
        by
          .split(/\s+/u)
          .map((id) => document.getElementById(id)?.textContent)
          .join(' '),
      )
    return clean(
      one.getAttribute('aria-label') ||
        (one.matches('input, [role=checkbox]')
          ? (one.closest('label')?.textContent ??
            (one as HTMLInputElement).labels?.[0]?.textContent)
          : spoken(one)),
    )
  }
  const named = (one: Element, step: any) => {
    if (step.pattern)
      return new RegExp(step.pattern[0], step.pattern[1]).test(nameOf(one))
    if (step.name === undefined) return true
    const name = nameOf(one)
    return step.exact
      ? name === step.name
      : name.toLowerCase().includes(step.name.toLowerCase())
  }
  let found: (Element | Document)[] = [document]
  for (const step of steps) {
    if (step.first) found = found.slice(0, 1)
    else if (step.visible)
      found = found.filter((one) => visible(one as Element))
    else {
      const css = step.css ?? ROLES[step.role]
      const all = new Set(
        found.flatMap((one) => [...one.querySelectorAll(css)]),
      )
      found = [...all].filter(
        (one) =>
          !step.role ||
          (visible(one) &&
            !one.closest('[aria-hidden=true], [inert]') &&
            named(one, step)),
      )
    }
  }
  return found as Element[]
}

export class Locator {
  constructor(
    readonly page: Page,
    private readonly steps: Step[],
  ) {}

  private with = (...steps: Step[]) =>
    new Locator(this.page, [...this.steps, ...steps])
  locator(css: string) {
    return css.endsWith(':visible')
      ? this.with({ css: css.replace(/:visible$/u, '') }, { visible: true })
      : this.with({ css })
  }
  getByRole(
    role: string,
    { name, exact = false }: { name?: string | RegExp; exact?: boolean } = {},
  ) {
    return this.with({
      role,
      exact,
      ...(name instanceof RegExp
        ? { pattern: [name.source, name.flags] as [string, string] }
        : name !== undefined && { name }),
    })
  }
  first = () => this.with({ first: true })
  filter = (_wanted: { visible: true }) => this.with({ visible: true })

  /** `run` on what is found, waited for; its text and its argument. */
  private on(run: string, arg?: unknown, limit = 20_000) {
    return this.page.run(`(async () => {
      const find = ${String(findAll)};
      const end = performance.now() + ${limit};
      let one;
      while (!(one = find(${JSON.stringify(this.steps)})[0])) {
        if (performance.now() > end) throw new Error('nothing like ' + ${JSON.stringify(JSON.stringify(this.steps))});
        await new Promise((done) => setTimeout(done, 20));
      }
      return (${run})(one, ${JSON.stringify(arg) ?? 'undefined'});
    })()`)
  }
  evaluate<Result>(
    run: (node: any, arg?: any) => Result,
    arg?: unknown,
  ): Promise<Awaited<Result>> {
    return this.on(String(run), arg)
  }
  evaluateAll<Result>(run: (nodes: any[]) => Result): Promise<Result> {
    return this.page.run(
      `(${String(run)})((${String(findAll)})(${JSON.stringify(this.steps)}))`,
    )
  }
  count = () => this.evaluateAll((all) => all.length)
  focus = () => this.evaluate((node) => node.focus())
  getAttribute = (name: string): Promise<string | null> =>
    this.evaluate((node, wanted) => node.getAttribute(wanted), name)
  boundingBox = (): Promise<{
    x: number
    y: number
    width: number
    height: number
  } | null> =>
    this.evaluate((node) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return width && height ? { x, y, width, height } : null
    })
}

interface Sent {
  readonly path: string
  readonly sent: number
  came: number | null
}

const KEYS: Record<string, { code: string; key: number; text?: string }> = {
  Enter: { code: 'Enter', key: 13, text: '\r' },
  Backspace: { code: 'Backspace', key: 8 },
}

export class Page {
  /** Every request of the tab, on the page's clock, without its query: a
   * link's has its key. */
  readonly requests: Sent[] = []
  constructor(
    readonly tab: Tab,
    private readonly owner: Context,
  ) {}

  setDefaultTimeout() {}
  context = () => this.owner

  async run(expression: string): Promise<any> {
    const { result, exceptionDetails } = await this.tab.raw(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: false,
      },
    )
    if (exceptionDetails)
      throw new Error(
        exceptionDetails.exception?.description ?? exceptionDetails.text,
      )
    return result.value
  }
  evaluate<Result>(
    run: ((arg?: any) => Result) | string,
    arg?: unknown,
  ): Promise<Awaited<Result>> {
    return this.run(`(${String(run)})(${JSON.stringify(arg) ?? 'undefined'})`)
  }
  addInitScript(run: ((arg?: any) => unknown) | string, arg?: unknown) {
    return this.tab.raw('Page.addScriptToEvaluateOnNewDocument', {
      source:
        typeof run === 'string'
          ? run
          : `(${String(run)})(${JSON.stringify(arg) ?? 'undefined'})`,
    })
  }
  async goto(url: string) {
    const { errorText } = await this.tab.raw('Page.navigate', { url })
    if (errorText) throw new Error(errorText)
  }
  async reload() {
    const was = await this.evaluate(() => performance.timeOrigin)
    await this.tab.raw('Page.reload')
    await this.waitForFunction(
      `() => performance.timeOrigin !== ${was} && document.readyState === 'complete'`,
      undefined,
      { timeout: 40_000 },
    )
  }
  async waitForFunction(
    run: (() => unknown) | string,
    arg?: unknown,
    { timeout = 20_000 } = {},
  ) {
    const end = Date.now() + timeout
    while (!(await this.evaluate(run as string, arg).catch(() => false))) {
      if (Date.now() > end) throw new Error('waited in vain')
      await sleep(50)
    }
  }
  waitForSelector = (css: string) =>
    this.waitForFunction(
      `() => document.querySelector(${JSON.stringify(css)}) !== null`,
      undefined,
      { timeout: 60_000 },
    )
  locator = (css: string) => new Locator(this, []).locator(css)
  getByRole = (...asked: Parameters<Locator['getByRole']>) =>
    new Locator(this, []).getByRole(...asked)

  private key(type: 'keyDown' | 'keyUp', name: string) {
    const known = KEYS[name]
    if (!known) throw new Error(`no key ${name}`)
    return this.tab.raw('Input.dispatchKeyEvent', {
      type: type === 'keyDown' && !known.text ? 'rawKeyDown' : type,
      key: name,
      code: known.code,
      windowsVirtualKeyCode: known.key,
      ...(type === 'keyDown' && known.text && { text: known.text }),
    })
  }
  keyboard = {
    down: (name: string) => this.key('keyDown', name),
    up: (name: string) => this.key('keyUp', name),
    press: async (name: string, { delay = 0 } = {}) => {
      await this.key('keyDown', name)
      await sleep(delay)
      await this.key('keyUp', name)
    },
  }
}

interface ContextOptions {
  readonly origin: string
  readonly cookies: readonly { name: string; value: string }[]
  readonly network: Network
}

/** One launch: a site of its own (`<launch>.localhost`), so that nothing it
 * keeps is another launch's, and nothing of the phone's owner is touched. */
class Context {
  private page: Page | null = null
  private opening?: Promise<Tab>
  constructor(
    private readonly browser: PhoneBrowser,
    private readonly options: ContextOptions,
  ) {}

  async newPage(): Promise<Page> {
    if (this.opening) throw new Error('one page per context')
    this.opening = Tab.open(this.browser.options.devtools)
    const tab = await this.opening
    try {
      return await this.prepare(tab)
    } catch (error) {
      await this.close()
      throw error
    }
  }

  private async prepare(tab: Tab) {
    const { emulate, pictures } = this.browser.options
    const { origin, cookies, network } = this.options
    tab.network = network
    const page = new Page(tab, this)
    this.page = page
    await tab.raw('Page.enable')
    await tab.raw('Network.enable')
    if (emulate) {
      await tab.raw('Emulation.setDeviceMetricsOverride', {
        width: 393,
        height: 760,
        deviceScaleFactor: 2.75,
        mobile: true,
      })
      await tab.raw('Emulation.setTouchEmulationEnabled', { enabled: true })
    } else await tab.raw('Page.bringToFront')
    for (const { name, value } of cookies)
      await tab.raw('Network.setCookie', {
        name,
        value,
        url: origin,
        httpOnly: true,
        sameSite: 'Lax',
      })
    // As the timings' `serviceWorkers: 'block'`.
    await page.addInitScript(() => {
      if (navigator.serviceWorker)
        navigator.serviceWorker.register = () => new Promise(() => {})
    })
    // The pictures come from the lab, on the page's own network.
    tab.on('Fetch.requestPaused', ({ requestId, request }) => {
      const { pathname } = new URL(request.url)
      void tab
        .raw('Fetch.continueRequest', { requestId, url: pictures + pathname })
        .catch(() => {})
    })
    await tab.raw('Fetch.enable', {
      patterns: [{ urlPattern: 'https://image.tmdb.org/*' }],
    })
    const open = new Map<string, Sent>()
    let clock = 0
    tab.on(
      'Network.requestWillBeSent',
      ({ requestId, request, wallTime, timestamp }) => {
        clock = wallTime - timestamp
        const one = {
          path: new URL(request.url).pathname.slice(0, 60),
          sent: wallTime * 1000,
          came: null,
        }
        open.set(requestId, one)
        page.requests.push(one)
      },
    )
    for (const end of ['Network.loadingFinished', 'Network.loadingFailed'])
      tab.on(end, ({ requestId, timestamp }) => {
        const one = open.get(requestId)
        if (one) one.came = (timestamp + clock) * 1000
      })
    return page
  }
  newCDPSession = (page: Page) => Promise.resolve(page.tab)

  async close() {
    // A launch timeout can race a target that is still being created.
    if (!this.page) await this.opening?.catch(() => undefined)
    const { page } = this
    if (!page) return
    this.page = null
    this.browser.requests = page.requests
    const cleared = await page.tab
      .raw('Storage.clearDataForOrigin', {
        origin: this.options.origin,
        storageTypes: 'all',
      })
      .then(
        () => true,
        () => false,
      )
    if (!cleared) console.error('Storage cleanup rejected')
    try {
      await closeTarget(this.browser.options.devtools, page.tab.id)
    } finally {
      page.tab.close()
    }
    if (!cleared && this.browser.options.strictCleanup)
      throw new Error('Gesture cleanup failed')
  }
}

export class PhoneBrowser {
  private readonly contexts: Context[] = []
  /** What the launch that closed last asked of the network. */
  requests: Sent[] = []
  constructor(readonly options: Options) {}
  newContext(options: ContextOptions) {
    const context = new Context(this, options)
    this.contexts.push(context)
    return Promise.resolve(context)
  }
  /** Closes what a launch that failed left open. */
  async sweep() {
    const results = await Promise.allSettled(
      this.contexts.splice(0).map((context) => context.close()),
    )
    const failure = results.find((result) => result.status === 'rejected')
    if (failure) throw failure.reason
  }
}
