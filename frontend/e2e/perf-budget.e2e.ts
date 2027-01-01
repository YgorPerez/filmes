import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { type Page, type Request, type Response } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, tab, test } from './support'

type RouteMetrics = {
  requests: number
  jsBytes: number
  cssBytes: number
  apiBytes: number
  serverFns: number
}

type RouteKey = 'cold:/entrar' | 'cold:/' | 'nav:/amigos' | 'nav:/explorar'

type NetworkBudget = {
  readme: string
  ceiling: Record<RouteKey, RouteMetrics>
  /** The phone's Início also loads the offer of the Android app (#2864). */
  phoneCeiling: Record<RouteKey, RouteMetrics>
}

const BUDGET_PATH = resolve(
  import.meta.dirname,
  '..',
  '..',
  '.github',
  'network-budget.json',
)

const MAX_GROWTH_RATIO = 1.1
const TIGHTEN_RATIO = 0.9
const MIN_TIGHTEN_BYTES = 1024
const MIN_TIGHTEN_COUNT = 5

const METRIC_KINDS: ReadonlyArray<[keyof RouteMetrics, 'bytes' | 'count']> = [
  ['requests', 'count'],
  ['jsBytes', 'bytes'],
  ['cssBytes', 'bytes'],
  ['apiBytes', 'bytes'],
  ['serverFns', 'count'],
]

function createRecorder(page: Page, origin: string) {
  let metrics: RouteMetrics = {
    requests: 0,
    jsBytes: 0,
    cssBytes: 0,
    apiBytes: 0,
    serverFns: 0,
  }
  let pending: Promise<void>[] = []
  /** What the page asked for and has not had yet. */
  const waiting = new Set<Request>()
  const onRequest = (request: Request) => void waiting.add(request)
  const onEnd = (request: Request) => void waiting.delete(request)

  const onResponse = (response: Response) => {
    const url = response.url()
    if (!url.startsWith(origin)) return
    const { pathname } = new URL(url)
    metrics.requests += 1
    if (pathname.startsWith('/_serverFn/')) metrics.serverFns += 1

    const contentType = response.headers()['content-type'] ?? ''
    const isJs = /javascript/i.test(contentType) || pathname.endsWith('.js')
    const isCss = /text\/css/i.test(contentType) || pathname.endsWith('.css')
    const isApi =
      pathname.startsWith('/_serverFn/') ||
      pathname.startsWith('/api/') ||
      /application\/json/i.test(contentType)

    if (!isJs && !isCss && !isApi) return

    const contentLength = response.headers()['content-length']
    const parsedLength =
      contentLength !== undefined ? Number.parseInt(contentLength, 10) : NaN

    const recordBytes = (bytes: number) => {
      if (isJs) metrics.jsBytes += bytes
      else if (isCss) metrics.cssBytes += bytes
      else if (isApi) metrics.apiBytes += bytes
    }

    if (Number.isFinite(parsedLength) && parsedLength >= 0) {
      recordBytes(parsedLength)
      return
    }

    const status = response.status()
    if (status === 204 || status === 304 || (status >= 300 && status < 400)) {
      return
    }

    pending.push(
      response
        .body()
        .then((buf) => recordBytes(buf.length))
        .catch(() => {}),
    )
  }

  page.on('request', onRequest)
  page.on('requestfinished', onEnd)
  page.on('requestfailed', onEnd)
  page.on('response', onResponse)

  return {
    reset() {
      metrics = {
        requests: 0,
        jsBytes: 0,
        cssBytes: 0,
        apiBytes: 0,
        serverFns: 0,
      }
      pending = []
    },
    isQuiet: () => waiting.size === 0,
    async snapshot(): Promise<RouteMetrics> {
      await Promise.all(pending)
      return { ...metrics }
    },
    stop() {
      page.off('request', onRequest)
      page.off('requestfinished', onEnd)
      page.off('requestfailed', onEnd)
      page.off('response', onResponse)
    },
  }
}

/** Waits for the files of a title's sheet, which a list asks for once it
 * stands still (#4914): all of them at once, so none is left to ask for when
 * its own file comes. */
async function sheetCame(
  sheet: Promise<Response | null>,
  isQuiet: () => boolean,
) {
  expect(
    (await sheet)?.ok(),
    "Explorar stood still and the file of a title's sheet (assets/title-sheet-*.js) did not come: its bytes would go unmeasured.",
  ).toBe(true)
  await expect
    .poll(isQuiet, { message: "The sheet's files are still coming" })
    .toBe(true)
}

function judgeNetworkBudget(
  measured: Record<RouteKey, RouteMetrics>,
  ceiling: Record<RouteKey, RouteMetrics>,
): string[] {
  const failures: string[] = []
  for (const route of Object.keys(ceiling) as RouteKey[]) {
    const cap = ceiling[route]
    const curr = measured[route]
    for (const [key, kind] of METRIC_KINDS) {
      const limit = cap[key]
      const value = curr[key]
      if (value > limit * MAX_GROWTH_RATIO) {
        failures.push(
          `${route} ${key}: ${value} exceeds ceiling ${limit} (+10% max ${(limit * MAX_GROWTH_RATIO).toFixed(1)})`,
        )
      } else {
        const minForTighten =
          kind === 'bytes' ? MIN_TIGHTEN_BYTES : MIN_TIGHTEN_COUNT
        if (limit > minForTighten && value < limit * TIGHTEN_RATIO) {
          failures.push(
            `${route} ${key}: ${value} is >10% below ceiling ${limit} — tighten .github/network-budget.json`,
          )
        }
      }
    }
  }
  return failures
}

test('network request, transfer-byte, and server-fn budgets hold on cold load and tab navigation', async ({
  browser,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error('baseURL is required')
  const origin = new URL(baseURL).origin

  // 1. Cold load /entrar (unauthenticated, fresh context, no SW).
  const guestContext = await browser.newContext({
    baseURL,
    serviceWorkers: 'block',
  })
  const guestPage = await guestContext.newPage()
  const guestRecorder = createRecorder(guestPage, origin)
  await guestPage.goto('/entrar', { waitUntil: 'networkidle' })
  await expect(
    guestPage.getByRole('link', { name: 'Entrar com Google' }),
  ).toBeVisible()
  const coldEntrar = await guestRecorder.snapshot()
  guestRecorder.stop()

  // Log in as Bruno to capture authenticated session cookies.
  await loginAsBruno(guestPage)
  const storageState = await guestContext.storageState()
  await guestContext.close()

  // 2. Cold load / (authenticated, fresh context with empty HTTP cache).
  const authContext = await browser.newContext({
    baseURL,
    storageState,
    serviceWorkers: 'block',
  })
  const page = await authContext.newPage()
  const recorder = createRecorder(page, origin)
  await page.goto('/', { waitUntil: 'networkidle' })
  await expect(
    page.getByRole('heading', { name: 'O que vai ser hoje?' }),
  ).toBeVisible()
  const coldHome = await recorder.snapshot()

  // Ensure React hydrated before triggering SPA tab navigation.
  const amigosTab = tab(page, 'Amigos')
  await reactHydrated(amigosTab)

  // 3. Client navigation -> /amigos.
  recorder.reset()
  await amigosTab.click()
  await expect(page).toHaveURL(/\/amigos$/u)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Amigos' }),
  ).toBeVisible()
  await page.waitForLoadState('networkidle')
  const navAmigos = await recorder.snapshot()

  // 4. Client navigation -> /explorar.
  recorder.reset()
  const sheet = page
    .waitForResponse(
      (response) => /\/assets\/title-sheet-[^/]+\.js$/u.test(response.url()),
      { timeout: 15_000 },
    )
    // No file in time: `sheetCame` says so.
    .catch(() => null)
  await tab(page, 'Explorar').click()
  await expect(page).toHaveURL(/\/explorar$/u)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Explorar' }),
  ).toBeVisible()
  await sheetCame(sheet, recorder.isQuiet)
  const navExplorar = await recorder.snapshot()

  recorder.stop()
  await authContext.close()

  const measured: Record<RouteKey, RouteMetrics> = {
    'cold:/entrar': coldEntrar,
    'cold:/': coldHome,
    'nav:/amigos': navAmigos,
    'nav:/explorar': navExplorar,
  }

  if (process.env.PRINT_NETWORK_BUDGET === '1') {
    console.log(JSON.stringify(measured, null, 2))
    return
  }

  const budget = JSON.parse(readFileSync(BUDGET_PATH, 'utf8')) as NetworkBudget
  const failures = judgeNetworkBudget(
    measured,
    isMobile ? budget.phoneCeiling : budget.ceiling,
  )
  expect(
    failures,
    `Network budget ratchet failed:\n${failures.join('\n')}\nMeasured:\n${JSON.stringify(measured, null, 2)}`,
  ).toEqual([])
})
