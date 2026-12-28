// The first command after opening Finder on the web (#4426).

// The timings opt in with E2E_COMMAND_SAMPLES.

import type {
  Browser,
  BrowserContext,
  CDPSession,
  Locator,
  Page,
} from '@playwright/test'
import {
  CATEGORIES,
  contextOptions,
  placeOf,
  press,
  readiness,
  slowDown,
  type Box,
  type Input,
} from './command-launch'
import { addProbe, timed, want, type Wanted } from './command-probe'
import { expect, loginAsBruno, reactHydrated, tab, test } from './support'
import { endTrace, inputsOf, timedSite, writeLines } from './timing-launch'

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

  for (const by of ['click', 'Enter']) {
    test(`a stopped tab recovers without the Navigation API after ${by}`, async ({
      page,
    }) => {
      await loginAsBruno(page)
      await page.clock.install()
      await page.addInitScript(() => {
        Object.defineProperty(window, 'navigation', { value: undefined })
      })
      const release = Promise.withResolvers<void>()
      await page.route(/\/assets\/.*\.js|\/explorar$/u, async (route) => {
        await release.promise
        await route.continue().catch(() => undefined)
      })
      const cdp = await page.context().newCDPSession(page)
      try {
        await page.goto('/', { waitUntil: 'commit' })
        const explore = tab(page, 'Explorar')
        await expect(explore).toBeVisible()
        const asked = page.waitForRequest(/\/explorar$/u)
        if (by === 'click') await explore.click({ noWaitAfter: true })
        else {
          await explore.focus()
          await page.keyboard.press('Enter')
        }
        await asked
        await cdp.send('Page.stopLoading')
        await page.clock.runFor(600)
        await expect(explore).toHaveAttribute('data-going', '')
        await page.clock.fastForward(10_000)
        await expect(page.locator('[data-tab][data-going]')).toHaveCount(0)
      } finally {
        release.resolve()
      }
    })

    test(`a stopped tab gives the mark back and the next keeps its own after ${by}`, async ({
      page,
    }) => {
      await loginAsBruno(page)
      const release = Promise.withResolvers<void>()
      await page.route(
        /\/assets\/.*\.js|\/(?:explorar|sessoes)$/u,
        async (route) => {
          await release.promise
          await route.continue().catch(() => undefined)
        },
      )
      // The page says what it shows at each change: it answers no question while
      // it waits for another one.
      const marks: string[] = []
      await page.exposeFunction('marks', (one: string) => void marks.push(one))
      await page.addInitScript(() =>
        new MutationObserver(() =>
          (window as unknown as { marks: (one: string) => void }).marks(
            [...document.querySelectorAll('[data-tab][data-going]')]
              .map((one) => one.getAttribute('href'))
              .join(),
          ),
        ).observe(document, { subtree: true, attributeFilter: ['data-going'] }),
      )
      const cdp = await page.context().newCDPSession(page)
      try {
        await page.goto('/', { waitUntil: 'commit' })
        const middle = async (name: 'Explorar' | 'Sessões') => {
          await expect(tab(page, name)).toBeVisible()
          const { x, y, width, height } = await placeOf(tab(page, name))
          return [x + width / 2, y + height / 2] as const
        }
        const [first, second] = [
          await middle('Explorar'),
          await middle('Sessões'),
        ]
        const stopped = page.waitForRequest(/\/explorar$/u)
        await page.mouse.click(...first)
        await stopped
        await expect.poll(() => marks.at(-1)).toBe('/explorar')
        await cdp.send('Page.stopLoading')
        await expect.poll(() => marks.at(-1)).toBe('')

        // Registered after the page's listener, so this task reads the mark
        // after the stopped navigation's cleanup, with the next response held.
        const afterError = Promise.withResolvers<string | null>()
        await page.exposeFunction('afterError', afterError.resolve)
        await page.evaluate(() => {
          const { navigation, afterError } = window as unknown as {
            navigation: EventTarget
            afterError: (href: string | null) => void
          }
          navigation.addEventListener(
            'navigateerror',
            () => {
              setTimeout(() => {
                afterError(
                  document
                    .querySelector('[data-tab][data-going]')
                    ?.getAttribute('href') ?? null,
                )
              })
            },
            { once: true },
          )
        })
        const opening = page.waitForRequest(/\/explorar$/u)
        await page.mouse.click(...first)
        await opening
        await expect.poll(() => marks.at(-1)).toBe('/explorar')
        marks.length = 0
        const asked = page.waitForRequest(/\/sessoes$/u)
        if (by === 'click') await page.mouse.click(...second)
        else {
          await page.keyboard.press('Tab')
          await page.keyboard.press('Enter')
        }
        await asked
        expect(await afterError.promise).toBe('/sessoes')
        await expect.poll(() => marks.at(-1)).toBe('/sessoes')
        expect(marks).not.toContain('')
      } finally {
        release.resolve()
      }
      await expect(page).toHaveURL(/\/sessoes$/)
    })
  }
})

// The timings: E2E_COMMAND_SAMPLES launches of each kind, one JSON line per
// launch in E2E_COMMAND_OUT. `docs/research/2026-12-27-web-first-command.md`
// has the procedure.
const samples = Number(process.env.E2E_COMMAND_SAMPLES ?? 0)
const out = process.env.E2E_COMMAND_OUT ?? 'test-results/first-command.jsonl'
/** `tab` or `menu`: what the commands ask for. */
const ask = process.env.E2E_COMMAND_ASK === 'menu' ? 'menu' : 'tab'
const traced = process.env.E2E_COMMAND_TRACE === '1'

/** The commands of a launch, in order. */
const TABS = [
  ['/explorar', 'Explorar'],
  ['/sessoes', 'Sessões'],
  ['/amigos', 'Amigos'],
  ['/', 'Início'],
] as const

interface Kind {
  readonly by: Input
  readonly when: 'early' | 'usable'
  readonly launch: 'cold' | 'warm'
}

/** What the launches share. */
interface Stage {
  readonly browser: Browser
  readonly origin: string
  /** The page that compares the pictures of the screen. */
  readonly judge: Page
  readonly project: string
  /** How wide the window is, in px. */
  readonly width: number
}

/** When a picture of the screen first shows `area` changed since the press:
 * the proof, apart from the page, of the times it gives. */
const pictured = (
  { judge, width }: Stage,
  pictures: readonly { at: number; jpeg: string }[],
  area: Box,
  pressed: number,
) =>
  judge.evaluate(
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
      area,
      view: width,
    },
  )

/** Início on the profile's network and processor, just painted. */
async function openHome(
  { browser, origin, project }: Stage,
  context: BrowserContext,
) {
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await slowDown(cdp, project === 'mobile')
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
  return { page, cdp }
}

/** What a launch asks for, and what to press for it. */
function stepsOf(
  page: Page,
  project: string,
  turn: number,
): [Wanted, Locator][] {
  if (ask === 'menu') {
    const menu =
      project === 'mobile'
        ? page.locator('main button[aria-label^="Opções"]')
        : page.locator('nav button')
    return [[{ menu: true }, menu.first()]]
  }
  const steps = TABS.map(([href, name]): [Wanted, Locator] => [
    { tab: href },
    tab(page, name),
  ])
  // The two rooms take turns: Sessões' is not in Início's colours.
  if (turn % 2) steps.unshift(...steps.splice(1, 1))
  return steps
}

/** Gives the commands one after the other; what came of each, and where it
 * was pressed. */
async function giveAll(
  page: Page,
  cdp: CDPSession,
  steps: readonly [Wanted, Locator][],
  by: Input,
) {
  const commands = []
  for (const [wanted, target] of steps) {
    if (ask === 'menu') await target.scrollIntoViewIfNeeded()
    await want(page, wanted)
    const box = await placeOf(target)
    await press(page, cdp, target, by)
    commands.push({ ...(await timed(page, 4000)), box })
    // The page it opened, before the next one.
    if (steps.length > 1) await page.waitForLoadState('networkidle')
  }
  return commands
}

async function launch(
  stage: Stage,
  context: BrowserContext,
  kind: Kind,
  turn: number,
) {
  const { page, cdp } = await openHome(stage, context)
  const ready = kind.when === 'usable' ? await readiness(page) : undefined
  const steps = stepsOf(page, stage.project, turn)
  // Pressed early, only the first command.
  if (!ready) steps.splice(1)
  const commands = await giveAll(page, cdp, steps, kind.by)
  const trace = traced ? await endTrace(stage.browser, page) : undefined
  const line = {
    project: stage.project,
    build: process.env.E2E_COMMAND_BUILD,
    traced,
    ...kind,
    ask,
    ready,
    start: await page.evaluate(() => performance.timeOrigin),
    commands: await Promise.all(
      commands.map(async ({ box, ...command }) => ({
        ...command,
        // Pressed early, what changes first is the intro leaving.
        seen:
          trace && ready
            ? await pictured(stage, trace.pictures, box, command.pressed)
            : undefined,
      })),
    ),
    frames: trace?.frames,
    drawn: trace?.drawn,
  }
  writeLines(out, [line])
  await page.close()
}

test(
  'the time of the first command',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!samples, 'Set E2E_COMMAND_SAMPLES to time the first command')
    test.setTimeout(samples * 120_000)
    await loginAsBruno(login)
    const storageState = await login.context().storageState()
    using site = await timedSite(baseURL!)
    const stage: Stage = {
      browser,
      origin: site.origin,
      judge: await browser.newPage(),
      project: info.project.name,
      width: info.project.use.viewport!.width,
    }
    for (let turn = 0; turn < samples; turn++)
      for (const by of inputsOf(info.project.name === 'mobile'))
        for (const when of ['early', 'usable'] as const) {
          const context = await browser.newContext({
            ...contextOptions(info.project.use),
            storageState,
          })
          for (const launched of ['cold', 'warm'] as const)
            await launch(stage, context, { by, when, launch: launched }, turn)
          await context.close()
        }
  },
)
