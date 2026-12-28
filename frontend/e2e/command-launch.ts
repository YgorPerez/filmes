// How the timings of a command on the web press and what they slow down
// (`first-command.e2e.ts`, #4426, `shelf-navigation.e2e.ts`, #4428,
// `page-transitions.e2e.ts`, #4431, and `title-pages.e2e.ts`, #4437): the same
// profiles, so their numbers stand side by side.

import { setTimeout as sleep } from 'node:timers/promises'
import type {
  BrowserContextOptions,
  CDPSession,
  Locator,
  Page,
} from '@playwright/test'

/** Lighthouse's own profiles of a computer and of a slow phone. */
const PROFILES = {
  desktop: { latency: 40, kbps: 10_240, cpu: 1 },
  mobile: { latency: 150, kbps: 1638.4, cpu: 4 },
}
/** Between the press and its release. */
export const HOLD_MS = 50
export const CATEGORIES = [
  'toplevel',
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'blink.user_timing',
]

export const contextOptions = ({
  viewport,
  isMobile,
  hasTouch,
  userAgent,
  deviceScaleFactor,
}: BrowserContextOptions): BrowserContextOptions => ({
  viewport,
  isMobile,
  hasTouch,
  userAgent,
  deviceScaleFactor,
})

export type Input = 'pointer' | 'keyboard' | 'touch'

/** Where to press; asked again when the page redraws it meanwhile. */
export async function placeOf(target: Locator) {
  for (let tries = 0; tries < 20; tries++) {
    const box = await target.boundingBox()
    if (box) return box
  }
  throw new Error('nothing to press')
}

export type Box = Awaited<ReturnType<typeof placeOf>>

/** The press alone: where the target is was asked before, so that two follow
 * each other as fast as a hand gives them. */
export async function pressAt(
  page: Page,
  cdp: CDPSession,
  box: Box,
  by: Input,
) {
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  if (by === 'touch') {
    const touch = (type: 'touchStart' | 'touchEnd', touchPoints: object[]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never)
    await touch('touchStart', [{ x, y }])
    await sleep(HOLD_MS)
    return touch('touchEnd', [])
  }
  await page.mouse.move(x, y)
  await page.mouse.down()
  await sleep(HOLD_MS)
  return page.mouse.up()
}

/** One finger's drag, `by` px in `moves`, let go still moving. */
export async function swipe(
  cdp: CDPSession,
  from: { x: number; y: number },
  by: { x: number; y: number },
  moves = 12,
) {
  const touch = (type: string, touchPoints: object[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never)
  await touch('touchStart', [from])
  for (let step = 1; step <= moves; step++) {
    await sleep(16)
    await touch('touchMove', [
      { x: from.x + (by.x * step) / moves, y: from.y + (by.y * step) / moves },
    ])
  }
  await touch('touchEnd', [])
}

/** A key, or several joined by `+`, held as long as a press is. */
export async function pressKey(page: Page, key: string) {
  const keys = key.split('+')
  for (const one of keys) await page.keyboard.down(one)
  await sleep(HOLD_MS)
  for (const one of keys.toReversed()) await page.keyboard.up(one)
}

export async function press(
  page: Page,
  cdp: CDPSession,
  target: Locator,
  by: Input,
) {
  if (by !== 'keyboard') return pressAt(page, cdp, await placeOf(target), by)
  await target.focus()
  return pressKey(page, 'Enter')
}

/** Closes the open sheet of a title. */
export const closeSheet = (page: Page, cdp: CDPSession, by: Input) =>
  by === 'keyboard'
    ? pressKey(page, 'Escape')
    : press(
        page,
        cdp,
        page.getByRole('dialog').getByRole('button', { name: 'Fechar' }),
        by,
      )

/** When the page could be used and when everything in its window was there,
 * from the start of its load. */
export const readiness = (page: Page) =>
  page.evaluate(async () => {
    const frame = () =>
      new Promise<void>((done) => requestAnimationFrame(() => done()))
    const tabs = document.querySelector('nav a[data-tab]')
    const isUsable = () =>
      Object.keys(tabs ?? {}).some((key) => key.startsWith('__reactProps$')) &&
      !document.documentElement.hasAttribute('data-intro')
    const isThere = (image: HTMLImageElement) => {
      if (image.complete) return true
      // A picture past the row's edge is asked for as it comes near. One
      // above the window, on a page she comes back to, never is.
      const { top, left, bottom } = image.getBoundingClientRect()
      return top > innerHeight || left > innerWidth || bottom < 0
    }
    const isWhole = () =>
      !document.querySelector('[aria-busy=true], [data-hero-skeleton]') &&
      [...document.images].every(isThere)
    let usable = 0
    for (;;) {
      if (!usable && isUsable()) usable = performance.now()
      const whole = isWhole()
      if (usable && whole) break
      await frame()
    }
    const [paint] = performance.getEntriesByName('first-contentful-paint')
    return { paint: paint?.startTime, usable, whole: performance.now() }
  })

/** The network and the processor of the profile, for the page of `cdp`. */
export async function slowDown(cdp: CDPSession, phone: boolean) {
  const profile = phone ? PROFILES.mobile : PROFILES.desktop
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: profile.latency,
    downloadThroughput: (profile.kbps * 1024) / 8,
    uploadThroughput: (profile.kbps * 1024) / 8,
  })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu })
}
