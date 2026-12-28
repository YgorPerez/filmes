import { chromium, type Page, type Route } from 'playwright'
import { readSeats, type ExpectedShowtime } from './cinemark-map.ts'
import {
  programming,
  openShowtime,
  mapAddress,
} from './cinemark-programming.ts'

import { site, assets, tunnel, readPartner } from './cinemark-public.ts'
type Load = (url: URL, signal: AbortSignal) => Response | Promise<Response>

async function destination(
  expected: ExpectedShowtime,
  load: Load,
  signal: AbortSignal,
) {
  if (expected.cinema === 'mooca') return programming(expected.title)
  if (
    expected.cinema !== 'guarulhos' ||
    !expected.id ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(expected.id)
  )
    throw new Error('invalid showtime')
  const partner = new URL('/partner/' + expected.id, site)
  const redirect = await load(partner, signal)
  await redirect.body?.cancel()
  const url = new URL(redirect.headers.get('location') ?? '', site)
  if (!isRedirect(redirect.status, url, expected.id))
    throw new Error('redirect')
  return url
}

function isRedirect(status: number, url: URL, id: string) {
  return (
    [301, 302, 303, 307, 308].includes(status) &&
    url.origin === site &&
    !url.username &&
    !url.password &&
    !url.hash &&
    /^\/filme\/[a-z0-9-]+\/assentos$/.test(url.pathname) &&
    url.search.toLowerCase() === '?sessionid=' + id.toLowerCase()
  )
}

function dependency(url: URL) {
  if (url.username || url.password || url.hash) return false
  if (url.origin === site) return /^\/(_next\/static|api)\//.test(url.pathname)
  return url.origin === assets && url.pathname.startsWith('/bff-api/')
}

// The dead proxy used by offline tests has no route to the internet.
function intercept(target: URL, load: Load | undefined, signal: AbortSignal) {
  let count = 0
  return async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    const allowed = request.isNavigationRequest()
      ? url.href === target.href || mapAddress(target, url)
      : dependency(url)
    if (
      !allowed ||
      request.method() !== 'GET' ||
      ++count > 180 ||
      signal.aborted
    )
      return route.abort()
    if (!load) return route.continue()
    return fulfill(route, url, load, signal)
  }
}

async function fulfill(
  route: Route,
  url: URL,
  load: Load,
  signal: AbortSignal,
) {
  try {
    const response = await load(url, signal)
    if (!response.ok) {
      console.warn('Cinema resource status', response.status)
      await response.body?.cancel()
      return await route.abort()
    }
    await route.fulfill({
      contentType: response.headers.get('content-type') ?? 'text/html',
      body: await response.text(),
    })
  } catch (error) {
    console.warn(
      'Cinema resource failure',
      error instanceof Error ? error.name : 'unknown',
    )
    await route.abort()
  }
}

export async function readMap(expected: ExpectedShowtime, load?: Load) {
  const signal = AbortSignal.timeout(35_000)
  const url = await destination(expected, load ?? readPartner, signal)
  const gateway = load ? undefined : await tunnel(signal)
  try {
    const map = await render(expected, url, gateway?.proxy, load, signal)
    signal.throwIfAborted()
    return map
  } catch (error) {
    // Closing Chromium on expiry may surface a page-closed error instead.
    signal.throwIfAborted()
    throw error
  } finally {
    gateway?.close()
  }
}

async function render(
  expected: ExpectedShowtime,
  url: URL,
  proxy: string | undefined,
  load: Load | undefined,
  signal: AbortSignal,
) {
  const browser = await chromium.launch({
    channel:
      process.platform === 'win32' || process.env.FILMES_GRAVACOES
        ? 'chrome'
        : undefined,
    headless: true,
    proxy: { server: proxy ?? 'http://127.0.0.1:1', bypass: '<-loopback>' },
    env: {
      SystemRoot: process.env.SystemRoot,
      HOME: '/tmp',
    },
    timeout: 5000,
  })
  const expire = () => {
    console.warn('Cinema reader timeout')
    void browser
      .close()
      .catch(() => console.warn('Cinema browser shutdown failed'))
  }
  signal.addEventListener('abort', expire, { once: true })
  try {
    signal.throwIfAborted()
    const context = await browser.newContext({
      acceptDownloads: false,
      serviceWorkers: 'block',
      timezoneId: 'America/Sao_Paulo',
      locale: 'en-US',
    })
    await context.route('**/*', intercept(url, load, signal))
    await context.routeWebSocket('**/*', (socket) => socket.close())
    return await navigate(await context.newPage(), url, expected)
  } finally {
    signal.removeEventListener('abort', expire)
    await browser.close()
  }
}

async function navigate(page: Page, url: URL, expected: ExpectedShowtime) {
  let failed = false
  page.on('response', (response) => {
    if (response.status() >= 400 || response.request().redirectedFrom()) {
      failed = true
      console.warn('Cinema resource rejected', response.status())
    }
  })
  page.setDefaultTimeout(27_000)
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  if (failed || page.url() !== url.href) throw new Error('navigation')
  const mapUrl =
    expected.cinema === 'mooca'
      ? await openShowtime(page, url, expected)
      : url.href
  const map = await readSeats(page, expected)
  if (failed || page.url() !== mapUrl || page.context().pages().length !== 1)
    throw new Error('navigation')
  return map
}
