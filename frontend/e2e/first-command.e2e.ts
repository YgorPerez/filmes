// The first command after opening Finder on the web (#4426).

// The timings opt in with E2E_COMMAND_SAMPLES.

import { appendFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import type {
  BrowserContext,
  BrowserContextOptions,
  CDPSession,
  Locator,
  Page,
} from '@playwright/test'
import { readTrace } from '../scripts/command-timing'
import { addProbe, timed, want, type Wanted } from './command-probe'
import { compressedSite } from './compressed-site'
import { expect, loginAsBruno, reactHydrated, tab, test } from './support'

/** The colours of the tabs to `hrefs` as `page` draws them at each press and
 * after its click. The page tells them: Playwright cannot ask a page that is
 * leaving. */
async function drawnTabs(page: Page, hrefs: string[]) {
  const drawn: string[][] = []
  await page.exposeFunction('tabsDrawn', (colors: string[]) => {
    drawn.push(colors)
  })
  await page.addInitScript((asked) => {
    const { tabsDrawn } = window as unknown as {
      tabsDrawn: (colors: string[]) => void
    }
    const tell = () =>
      tabsDrawn(
        asked.map((href) => {
          const link = document.querySelector(`[data-tab][href="${href}"]`)
          return link ? getComputedStyle(link).color : 'none'
        }),
      )
    addEventListener('pointerdown', tell, true)
    // Two frames: what the click left for right after it is drawn too.
    addEventListener(
      'click',
      () => requestAnimationFrame(() => requestAnimationFrame(tell)),
      true,
    )
  }, hrefs)
  return drawn
}

/** The first tab was the current one, and the press gave its look to the
 * second; the third never had it. */
async function expectMarkMoved(drawn: string[][]) {
  await expect.poll(() => drawn.length).toBe(2)
  const [before, after] = drawn
  const [marked, , plain] = before!
  expect(marked).not.toBe(plain)
  expect(after).toEqual([plain, marked, plain])
}

test.describe('before the scripts arrive', () => {
  test.use({ serviceWorkers: 'block' })

  const pressEarly =
    (listening: boolean) =>
    async ({ page }: { page: Page }) => {
      await loginAsBruno(page)
      // React already listens and has yet to take the tab: it stops the click,
      // which the browser still follows.
      if (listening)
        await page.addInitScript(() =>
          document.addEventListener('click', (event) =>
            event.stopPropagation(),
          ),
        )
      const release = Promise.withResolvers<void>()
      await page.route('**/assets/*.js', async (route) => {
        await release.promise
        await route.continue().catch(() => undefined)
      })
      let opened = 0
      await page.route('**/explorar', async (route) => {
        opened += 1
        await release.promise
        await route.continue()
      })
      const drawn = await drawnTabs(page, ['/', '/explorar', '/sessoes'])
      const explore = tab(page, 'Explorar')
      try {
        await page.goto('/', { waitUntil: 'commit' })
        await expect(explore).toBeVisible()
        await explore.click({ noWaitAfter: true })
        await expect.poll(() => opened).toBe(1)
        await expectMarkMoved(drawn)
      } finally {
        release.resolve()
      }
      await expect(page).toHaveURL(/\/explorar$/)
      await reactHydrated(explore)
      await expect(explore).toHaveAttribute('aria-current', 'page')
      expect(opened).toBe(1)
      await page.goBack()
      await expect(tab(page, 'Início')).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('[data-tab][data-going]')).toHaveCount(0)
    }

  test(
    'a pressed tab is marked while the browser opens its page, once',
    { tag: '@layout' },
    pressEarly(false),
  )

  test(
    'the same when React listens but has not taken the tab yet',
    { tag: '@layout' },
    pressEarly(true),
  )
})

// The timings: E2E_COMMAND_SAMPLES launches of each kind, one JSON line per
// launch in E2E_COMMAND_OUT. `docs/research/2026-12-27-web-first-command.md`
// has the procedure.
const samples = Number(process.env.E2E_COMMAND_SAMPLES ?? 0)
const out = process.env.E2E_COMMAND_OUT ?? 'test-results/first-command.jsonl'
/** `tab` or `menu`: what the commands ask for. */
const ask = process.env.E2E_COMMAND_ASK === 'menu' ? 'menu' : 'tab'
const traced = process.env.E2E_COMMAND_TRACE === '1'

/** Lighthouse's own profiles of a computer and of a slow phone. */
const PROFILES = {
  desktop: { latency: 40, kbps: 10_240, cpu: 1 },
  mobile: { latency: 150, kbps: 1638.4, cpu: 4 },
}
/** The commands of a launch, in order. */
const TABS = [
  ['/explorar', 'Explorar'],
  ['/sessoes', 'Sessões'],
  ['/amigos', 'Amigos'],
  ['/', 'Início'],
] as const
/** Between the press and its release. */
const HOLD_MS = 50
const CATEGORIES = [
  'toplevel',
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'blink.user_timing',
]

const contextOptions = ({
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

type Input = 'pointer' | 'keyboard' | 'touch'

/** Where to press; asked again when the page redraws it meanwhile. */
async function placeOf(target: Locator) {
  for (let tries = 0; tries < 20; tries++) {
    const box = await target.boundingBox()
    if (box) return box
  }
  throw new Error('nothing to press')
}

async function press(page: Page, cdp: CDPSession, target: Locator, by: Input) {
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

/** When the page could be used and when everything in its window was there,
 * from the start of its load. */
const readiness = (page: Page) =>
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
        [...document.images].every(
          (image) =>
            image.complete || image.getBoundingClientRect().top > innerHeight,
        )
      if (usable && whole) break
      await frame()
    }
    const [paint] = performance.getEntriesByName('first-contentful-paint')
    return { paint: paint?.startTime, usable, whole: performance.now() }
  })

test(
  'the time of the first command',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!samples, 'Set E2E_COMMAND_SAMPLES to time the first command')
    test.setTimeout(samples * 120_000)
    const phone = info.project.name === 'mobile'
    const profile = phone ? PROFILES.mobile : PROFILES.desktop
    await loginAsBruno(login)
    const storageState = await login.context().storageState()
    using site = await compressedSite(baseURL!)
    const origin = site.origin.replace('127.0.0.1', 'localhost')

    const judge = await browser.newPage()

    /** When a picture of the screen first shows `box` changed since the
     * press: the proof, apart from the page, of the times it gives. */
    const pictured = (
      eye: Page,
      pictures: readonly { at: number; jpeg: string }[],
      box: { x: number; y: number; width: number; height: number },
      pressed: number,
    ) =>
      eye.evaluate(
        async ({ shots, area, view }) => {
          const read = async (jpeg: string) => {
            const image = new Image()
            image.src = `data:image/jpeg;base64,${jpeg}`
            await image.decode()
            const scale = image.width / view
            const [w, h] = [area.width * scale, area.height * scale]
            const canvas = new OffscreenCanvas(Math.ceil(w), Math.ceil(h))
            const context = canvas.getContext('2d')!
            context.drawImage(image, -area.x * scale, -area.y * scale)
            return context.getImageData(0, 0, canvas.width, canvas.height).data
          }
          const before = shots.findLast((shot) => shot.after <= 0)
          if (!before) return null
          const old = await read(before.jpeg)
          for (const shot of shots.filter(({ after }) => after > 0)) {
            const now = await read(shot.jpeg)
            // JPEG noise stays under 40 of 255.
            const changed = now.filter(
              (value, i) => Math.abs(value - old[i]!) > 40,
            ).length
            if (changed > now.length * 0.01) return shot.after
          }
          return null
        },
        {
          shots: pictures
            .filter(({ at }) => at > pressed - 1000 && at < pressed + 1500)
            .map(({ at, jpeg }) => ({ after: at - pressed, jpeg })),
          area: box,
          view: info.project.use.viewport!.width,
        },
      )

    async function launch(
      context: BrowserContext,
      kind: { by: Input; when: 'early' | 'usable'; launch: 'cold' | 'warm' },
      turn: number,
    ) {
      const page = await context.newPage()
      const cdp = await context.newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: profile.latency,
        downloadThroughput: (profile.kbps * 1024) / 8,
        uploadThroughput: (profile.kbps * 1024) / 8,
      })
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu })
      await addProbe(page)
      if (traced)
        await browser.startTracing(page, {
          screenshots: true,
          categories: CATEGORIES,
        })
      await page.goto(origin, { waitUntil: 'commit' })
      await page.waitForFunction(
        () =>
          performance.getEntriesByName('first-contentful-paint').length > 0 &&
          document.querySelector('nav a[data-tab]'),
      )
      const ready = kind.when === 'usable' ? await readiness(page) : undefined
      const commands = []
      const steps: [Wanted, Locator][] =
        ask === 'menu'
          ? [
              [
                { menu: true },
                phone
                  ? page.locator('main button[aria-label^="Opções"]').first()
                  : page.locator('nav button').first(),
              ],
            ]
          : TABS.map(([href, name]) => [{ tab: href }, tab(page, name)])
      // The two rooms take turns: Sessões' is not in Início's colours.
      if (ask === 'tab' && turn % 2) steps.unshift(...steps.splice(1, 1))
      // Pressed early, only the first command.
      if (!ready) steps.splice(1)
      for (const [wanted, target] of steps) {
        if (ask === 'menu') await target.scrollIntoViewIfNeeded()
        await want(page, wanted)
        const box = await placeOf(target)
        await press(page, cdp, target, kind.by)
        commands.push({ ...(await timed(page, 4000)), box })
        // The page it opened, before the next one.
        if (steps.length > 1) await page.waitForLoadState('networkidle')
      }
      const clock = await page.evaluate(
        () =>
          performance.timeOrigin + performance.mark('command-clock').startTime,
      )
      const trace = traced
        ? readTrace(
            (
              JSON.parse(String(await browser.stopTracing())) as {
                traceEvents: Parameters<typeof readTrace>[0]
              }
            ).traceEvents,
            { name: 'command-clock', at: clock },
          )
        : undefined
      const start = await page.evaluate(() => performance.timeOrigin)
      const line = {
        project: info.project.name,
        build: process.env.E2E_COMMAND_BUILD,
        traced,
        ...kind,
        ask,
        ready,
        start,
        commands: await Promise.all(
          commands.map(async ({ box, ...command }) => ({
            ...command,
            // Pressed early, what changes first is the intro leaving.
            seen:
              trace && ready
                ? await pictured(judge, trace.pictures, box, command.pressed)
                : undefined,
          })),
        ),
        frames: trace?.frames,
        drawn: trace?.drawn,
      }
      appendFileSync(out, `${JSON.stringify(line)}\n`)
      await page.close()
    }

    const inputs: Input[] = phone ? ['touch'] : ['pointer', 'keyboard']
    for (let turn = 0; turn < samples; turn++)
      for (const by of inputs)
        for (const when of ['early', 'usable'] as const) {
          const context = await browser.newContext({
            ...contextOptions(info.project.use),
            storageState,
          })
          await launch(context, { by, when, launch: 'cold' }, turn)
          await launch(context, { by, when, launch: 'warm' }, turn)
          await context.close()
        }
  },
)
