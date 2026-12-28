// How the timings of a command on the web press and what they slow down
// (`first-command.e2e.ts`, #4426, and `shelf-navigation.e2e.ts`, #4428): the
// same profiles, so their numbers stand side by side.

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

export async function press(
  page: Page,
  cdp: CDPSession,
  target: Locator,
  by: Input,
) {
  if (by === 'keyboard') {
    await target.focus()
    await page.keyboard.down('Enter')
    await sleep(HOLD_MS)
    return page.keyboard.up('Enter')
  }
  const box = await placeOf(target)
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

/** When the page could be used and when everything in its window was there,
 * from the start of its load. */
export const readiness = (page: Page) =>
  page.evaluate(async () => {
    const frame = () =>
      new Promise<void>((done) => requestAnimationFrame(() => done()))
    const root = document.documentElement
    const tabs = document.querySelector('nav a[data-tab]')
    let usable = 0
    for (;;) {
      const alive = Object.keys(tabs ?? {}).some((key) =>
        key.startsWith('__reactProps$'),
      )
      if (!usable && alive && !root.hasAttribute('data-intro'))
        usable = performance.now()
      const whole =
        !document.querySelector('[aria-busy=true], [data-hero-skeleton]') &&
        [...document.images].every((image) => {
          if (image.complete) return true
          // A picture past the row's edge is asked for as it comes near.
          const { top, left } = image.getBoundingClientRect()
          return top > innerHeight || left > innerWidth
        })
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
