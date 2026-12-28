// What the timings of a flow on the web share (spec #4418): the site, the
// pictures and the Chrome they run on, the page of a launch, and the lines it
// writes. How each one presses is in `command-launch.ts`.

import { appendFileSync, mkdirSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  chromium,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { readTrace } from '../scripts/command-timing'
import { contextOptions, readiness, type Input } from './command-launch'
import { compressedSite } from './compressed-site'
import { posterSite } from './shelf-posters'

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>

/** The site as Nginx serves it, on the name its login is for. */
export async function timedSite(baseURL: string) {
  const site = await compressedSite(baseURL)
  return {
    origin: site.origin.replace('127.0.0.1', 'localhost'),
    [Symbol.dispose]: () => site[Symbol.dispose](),
  }
}

/** The context of a launch, with the login of `storageState`. */
export const launchContext = (
  use: BrowserContextOptions,
  storageState: StorageState,
) => ({
  ...contextOptions(use),
  storageState,
  // Its reads are out of reach of the page's slow network.
  serviceWorkers: 'block' as const,
})

/** What the launches of a timing share: the site, the pictures of its titles,
 * drawn by `painter`, a Chrome that asks for them there, and the context of
 * each launch, with the login of `login`. `without`: the arguments of
 * Playwright's own that Chrome leaves out. */
export async function timingStage({
  painter,
  login,
  info,
  baseURL,
  without = [],
}: {
  painter: Page
  login: Page
  info: TestInfo
  baseURL: string
  without?: string[]
}) {
  const storageState = await login.context().storageState()
  const site = await timedSite(baseURL)
  mkdirSync(info.outputDir, { recursive: true })
  const posters = await posterSite(painter, info.outputDir)
  const chrome = await chromium.launch({
    channel: 'chrome',
    ignoreDefaultArgs: without,
    args: [
      `--host-resolver-rules=MAP image.tmdb.org:443 127.0.0.1:${posters.port}, MAP www.youtube-nocookie.com ~NOTFOUND`,
      '--ignore-certificate-errors',
    ],
  })
  return {
    origin: site.origin,
    posters,
    chrome,
    context: launchContext(info.project.use, storageState),
    project: info.project.name,
    async [Symbol.asyncDispose]() {
      await chrome.close()
      posters[Symbol.dispose]()
      site[Symbol.dispose]()
    },
  }
}
export type Stage = Pick<
  Awaited<ReturnType<typeof timingStage>>,
  'origin' | 'chrome' | 'context' | 'project'
>

/** The inputs of a profile, each with launches of its own. */
export const inputsOf = (phone: boolean): readonly Input[] =>
  phone ? ['touch'] : ['pointer', 'keyboard']

/** Opens `url` and waits for all of its window; what `readiness` says. */
export async function arrive(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'commit' })
  await page.waitForSelector('nav a[data-tab]')
  return readiness(page)
}

/** Asks `is` each `every` ms until it holds, `limit` ms at most. */
export async function waitUntil(
  limit: number,
  is: () => Promise<boolean>,
  every = 50,
) {
  const until = Date.now() + limit
  while (!(await is()) && Date.now() < until) await sleep(every)
}

/** Marks the trace with `name`; when that was, on the page's clock. */
export const markClock = (page: Page, name: string) =>
  page.evaluate(
    (mark) => performance.timeOrigin + performance.mark(mark).startTime,
    name,
  )

type TraceEvents = Parameters<typeof readTrace>[0]

export async function stopTrace(browser: Browser) {
  const trace = JSON.parse(String(await browser.stopTracing())) as {
    traceEvents: TraceEvents
  }
  return trace.traceEvents
}

/** Ends the trace of `page`, on the page's clock. */
export async function endTrace(browser: Browser, page: Page) {
  const name = 'command-clock'
  const at = await markClock(page, name)
  return readTrace(await stopTrace(browser), { name, at })
}

/** One JSON line each, at the end of the file `out`. */
export const writeLines = (out: string, lines: readonly object[]) =>
  appendFileSync(out, lines.map((line) => JSON.stringify(line) + '\n').join(''))
