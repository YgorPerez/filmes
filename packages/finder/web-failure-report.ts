import { errorFacts } from './error-facts.ts'
import {
  isCancelled,
  readWaiting,
  saveWaiting,
  WAITING,
  waitingOf,
  type FailurePage,
  type FailureReceiver,
  type WaitingFailure,
} from './failure-report.ts'
import { browserContext } from './playback-outcome.ts'

// The site's Relatórios de falha on their way out (#2924). The server is asked first whether one may leave, only
// once something failed: a play waits for nothing, and a Conta that turned the reports off sends nothing about it.

const ADDRESS = '/api/falhas'

/** The browsers by what only they put in the user agent; Chrome and Safari
 * last, since the others claim to be them. */
const BROWSERS: [name: string, version: RegExp][] = [
  ['samsung', /SamsungBrowser\/([\d.]+)/],
  ['edge', /Edg(?:A|iOS)?\/([\d.]+)/],
  ['opera', /OPR\/([\d.]+)/],
  ['firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
  ['chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
  ['safari', /Version\/([\d.]+).*Safari/],
]
const SYSTEMS: [name: string, version: RegExp][] = [
  ['android', /Android ([\d.]+)/],
  ['ios', /(?:iPhone OS|CPU OS) ([\d_]+)/],
  ['windows', /Windows NT ([\d.]+)/],
  ['chromeos', /CrOS \S+ ([\d.]+)/],
  ['macos', /Mac OS X ([\d_.]+)/],
  ['linux', /Linux/],
]

function match(agent: string, known: typeof BROWSERS) {
  for (const [name, form] of known) {
    const found = form.exec(agent)
    // Two numbers say which one it is, and four would look like an address.
    if (found)
      return {
        name,
        version: found[1]?.split(/[._]/).slice(0, 2).join('.') || undefined,
      }
  }
}

/** The browser, its engine and the system, from the user agent. */
export function browserOf(agent: string, brave = false) {
  const browser = match(agent, BROWSERS)
  const system = match(agent, SYSTEMS)
  const engine =
    system?.name === 'ios' || browser?.name === 'safari'
      ? 'webkit'
      : browser?.name === 'firefox'
        ? 'gecko'
        : browser && 'blink'
  return {
    browser: brave ? 'brave' : browser?.name,
    browserVersion: browser?.version,
    engine,
    system: system?.name,
    systemVersion: system?.version,
  }
}

/** Whether a crawler draws this page: it says so, or names no system, which
 * every browser someone uses does. */
const isCrawler = (agent: string) =>
  /(?:bot|crawler|spider)\/|\bcompatible;/i.test(agent) ||
  match(agent, SYSTEMS) === undefined

/** How long a page took, or how smooth it was. */
const isPace = ({ operation, took, fps }: WaitingFailure['failure']) =>
  operation === 'page' && (took !== undefined || fps !== undefined)

/** On a Casa's browser, the answer depends on who is watching. */
const ask = (watchers: readonly string[]) =>
  fetch(`${ADDRESS}?${new URLSearchParams(watchers.map((w) => ['quem', w]))}`)

/** Throws when the server did not say: that is no no. */
async function leaves(watchers: readonly string[]) {
  const answer = await ask(watchers)
  const { automatic } = (await answer.json()) as { automatic?: unknown }
  if (!answer.ok || typeof automatic !== 'boolean') throw new Error('No answer')
  return automatic
}

/** The report of `failure` on this browser, which runs `version` of the
 * site. */
export function siteReport(version: string, failure: object) {
  const context = browserContext()
  return {
    ...failure,
    client: 'site' as const,
    version,
    device: {
      kind: context?.device,
      network: context?.network,
      ...browserOf(navigator.userAgent, 'brave' in navigator),
      // A program drives this browser (#5919).
      test: navigator.webdriver || undefined,
    },
  }
}

/** Sends one; false while it has to wait: no connection, too many from this
 * device, or a server that cannot take it. */
async function sent({ at, version, watchers, failure, times }: WaitingFailure) {
  if (!(await leaves(watchers))) return true
  const { status } = await fetch(ADDRESS, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      watchers,
      report: {
        ...siteReport(version, failure),
        times,
        waited: Date.now() - at,
      },
    }),
    // She may leave the page that failed.
    keepalive: true,
  })
  return status !== 429 && status < 500
}

/** What `error` says, or none when it is not the site's to fix: someone gave
 * up, or the code is a browser extension's or of no file of ours. */
function siteError(error: unknown) {
  const stack = String((error as Error | null | undefined)?.stack)
  const facts = errorFacts(error)
  if (isCancelled(error) || /-extension:\/\//.test(stack)) return undefined
  return facts.request || stack.includes(`${location.origin}/assets/`)
    ? facts
    : undefined
}

/** The failed requests this page reported: the error it met and the answer's
 * own number say the same one. */
const reported = new Set<string>()

const MONTH_MS = 30 * 86_400_000

/** Two that say the same are one failure that came again. */
const said = ({ who, failure }: WaitingFailure) => {
  const { operation, code, film, episodeId, request, stack, took, fps } =
    failure
  return JSON.stringify([
    who,
    operation,
    code,
    film,
    episodeId,
    failure.playbackStart?.id,
    request,
    stack?.[0],
    // Of a slow page or low-FPS page, which has no line in the code (#3167, #4420).
    took === undefined && fps === undefined ? undefined : failure.route,
  ])
}

/** Puts `failure` with the ones that wait, or counts it in an equal one. */
function wait(failure: WaitingFailure) {
  const waiting = readWaiting()
  const same = waiting.find((other) => said(other) === said(failure))
  if (same) same.times = (same.times ?? 1) + 1
  else waiting.push(failure)
  // The moment is its number here.
  while (!same && waiting.some((w) => w !== failure && w.at === failure.at))
    failure.at++
  saveWaiting(waiting)
}

/** The failures of this device on their way out, from a page that runs
 * `version` of the site: each one waits on the device until the server has
 * it, so a lost connection or a closed page loses none. */
export const siteFailures = (
  version: string,
  page: () => FailurePage = () => ({}),
) => {
  async function drain() {
    takeRaw()
    for (;;) {
      const [first] = readWaiting()
      if (!first) return localStorage.removeItem(WAITING)
      const leaves =
        first.who === page().who && Date.now() - first.at < MONTH_MS
      if (leaves && !(await sent(first))) return
      // Another may have come meanwhile.
      saveWaiting(readWaiting().filter(({ at }) => at !== first.at))
    }
  }
  /** What a page that could not load this left has no code yet
   * (`page-failures.ts`): its errors are told, or dropped, as any other. */
  function takeRaw() {
    const waiting = readWaiting()
    const told = waiting.filter(({ failure }) => failure.code)
    if (told.length === waiting.length) return
    saveWaiting(told)
    for (const { raw, leaving, ...left } of waiting) {
      const facts = !left.failure.code && siteError(raw)
      // What a page on its way out gave up is no failure, as in `keep`.
      if (facts && !(leaving && facts.code === 'network_error'))
        wait({ ...left, failure: { ...left.failure, ...facts } })
    }
  }
  // Without Web Locks, at least serialize sends from this page.
  let turn = Promise.resolve()
  /** One tab at a time, or each would send them all. */
  async function flush() {
    const { locks } = navigator as { locks?: LockManager }
    try {
      if (locks) await locks.request(WAITING, drain)
      else {
        turn = turn.then(drain, drain)
        await turn
      }
    } catch {
      /* They wait for the next page, or for the connection. */
    }
  }
  async function keep(
    ...[failure, watchers]: Parameters<FailureReceiver['send']>
  ) {
    const waiting = waitingOf(failure, watchers, version, page())
    // Nobody waited for it, and a crawler's machine draws at its own pace. An
    // error it meets is still ours.
    if (isPace(waiting.failure) && isCrawler(navigator.userAgent)) return
    // A page of a title is about it; a slow one says its own.
    if (failure.operation !== 'playback' && !('film' in failure))
      waiting.failure.film = /\/(tt\d{7,10})(?:\/|$)/.exec(
        location.pathname,
      )?.[1]
    if ('error' in failure) {
      const facts = siteError(failure.error)
      if (!facts) return
      // The name it was given says more than the kind of its error (#5282).
      Object.assign(
        waiting.failure,
        facts,
        failure.code && { code: failure.code },
      )
      // A page on its way out gives up its requests as if the network had
      // failed; by the end of this it is gone.
      if (facts.code === 'network_error')
        await new Promise((done) => setTimeout(done, 1000))
    }
    const { request } = waiting.failure
    if (request && reported.has(request)) return
    if (request) reported.add(request)
    try {
      wait(waiting)
    } catch {
      // No storage in this browser: it goes now or never.
      await sent(waiting).catch(() => undefined)
    }
    await flush()
  }
  return {
    leaves,
    flush,
    send: (...said) => void keep(...said),
  } satisfies FailureReceiver & { flush: () => Promise<void> }
}

/** What the button sends (#2928); `image` is a JPEG in base64. */
export type ButtonReport = {
  watchers: readonly string[]
  report: object
  text?: string
  image?: string
}

/** Whether the button takes a text and an image from who is watching: a
 * child sends neither. */
export async function takesWords(watchers: readonly string[]) {
  const { words } = (await (await ask(watchers)).json()) as { words?: unknown }
  return words === true
}

/** Sends one by the button; the answer's status, or 0 with no answer. */
export async function sendByButton(report: ButtonReport) {
  try {
    const { status } = await fetch(`${ADDRESS}?botao=1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(report),
    })
    return status
  } catch {
    return 0
  }
}
