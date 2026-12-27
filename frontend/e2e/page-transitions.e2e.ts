// The tabs, their pages and the menus on the web (#4431): what a press asks
// for is what comes, and the timings, which opt in with E2E_TRANSITION_LAUNCHES.

import { appendFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import type { CDPSession, Page } from '@playwright/test'
import { readTrace } from '../scripts/command-timing'
import {
  transitionAnswer,
  type Sample,
  type Wanted,
} from '../scripts/transition-timing'
import {
  CATEGORIES,
  contextOptions,
  HOLD_MS,
  placeOf,
  readiness,
  slowDown,
  type Input,
} from './command-launch'
import { compressedSite } from './compressed-site'
import { addTransitionProbe, forget, goBack, seen } from './transition-probe'
import { expect, loginAsBruno, reactHydrated, tab, test } from './support'

const TABS = {
  today: 'Início',
  explore: 'Explorar',
  sessions: 'Sessões',
  friends: 'Amigos',
  you: 'Você',
} as const
type Tab = keyof typeof TABS
/** The first heading of each tab's page. */
const HEADINGS: Record<Tab, string> = {
  ...TABS,
  today: 'O que vai ser hoje?',
  you: 'Bruno',
}

/** The tab with the look of the current one, by its colour or its tint. */
const markedTab = (page: Page) =>
  page.evaluate(() => {
    const tabs = [
      ...document.querySelectorAll<HTMLElement>('nav a[data-tab]'),
    ].filter((one) => one.checkVisibility())
    const looks = tabs.map((one) => {
      const { color, backgroundColor } = getComputedStyle(one)
      return innerWidth < 900 ? color : backgroundColor
    })
    const alone = tabs.filter(
      (_, i) => looks.indexOf(looks[i]!) === looks.lastIndexOf(looks[i]!),
    )
    return alone.length === 1 ? alone[0]!.dataset.tab : undefined
  })

/** The mark, the page and its address are all of `id`. */
async function expectOn(page: Page, id: Tab) {
  await expect(
    page.getByRole('heading', { level: 1, name: HEADINGS[id] }),
  ).toBeVisible()
  await expect(page.locator('main[aria-busy=true]')).toHaveCount(0)
  await expect(tab(page, TABS[id])).toHaveAttribute('aria-current', 'page')
  await expect(
    page.locator('nav a[data-tab][aria-current=page]:visible'),
  ).toHaveCount(1)
  await expect.poll(() => markedTab(page)).toBe(id)
  await expect(page).toHaveTitle(new RegExp(`^${TABS[id]} `))
}

/** Presses the pointer or the finger on `box`; what lets it go. */
async function pressDown(page: Page, box: Box, phone: boolean) {
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  if (!phone) {
    await page.mouse.move(x, y)
    await page.mouse.down()
    return () => page.mouse.up()
  }
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: string, touchPoints: object[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never)
  await touch('touchStart', [{ x, y }])
  return () => touch('touchEnd', [])
}

test.describe('the tabs', () => {
  test.use({ serviceWorkers: 'block' })

  /** `path` with the code and the reads of the next page held until `release`. */
  async function heldPage(page: Page, path = '/') {
    await loginAsBruno(page)
    await page.goto(path)
    await reactHydrated(tab(page, 'Sessões'))
    const gate = Promise.withResolvers<void>()
    await page.route(/\/_serverFn\/|\/assets\/.*\.js/u, async (route) => {
      await gate.promise
      await route.continue().catch(() => undefined)
    })
    return () => gate.resolve()
  }

  test(
    'she changes her mind while a page opens: the last tab wins, and Back agrees',
    { tag: '@layout' },
    async ({ page }) => {
      const release = await heldPage(page)
      try {
        await tab(page, 'Explorar').click()
        await expect.poll(() => markedTab(page)).toBe('explore')
        await tab(page, 'Amigos').click()
        await expect.poll(() => markedTab(page)).toBe('friends')
      } finally {
        release()
      }
      await expectOn(page, 'friends')
      await page.goBack()
      await expectOn(page, 'explore')
      await page.goBack()
      await expectOn(page, 'today')
    },
  )

  test(
    'a tab is marked as she presses it, and not when she lets go elsewhere',
    { tag: '@layout' },
    async ({ page, isMobile }) => {
      await loginAsBruno(page)
      await page.goto('/')
      await reactHydrated(tab(page, 'Explorar'))
      const box = await placeOf(tab(page, 'Explorar'))
      const letGo = await pressDown(page, box, isMobile)
      await expect.poll(() => markedTab(page)).toBe('explore')
      await expect(page).toHaveURL(/\/$/)
      if (isMobile) {
        await letGo()
        await expectOn(page, 'explore')
        await page.goBack()
        await expectOn(page, 'today')
        return
      }
      await page.mouse.move(400, 400)
      await letGo()
      await expectOn(page, 'today')
      await expect(page).toHaveURL(/\/$/)
    },
  )

  test(
    'a press held while the page changes under it still counts',
    { tag: '@layout' },
    async ({ page, isMobile }) => {
      const release = await heldPage(page)
      let letGo
      try {
        const box = await placeOf(tab(page, 'Amigos'))
        await tab(page, 'Explorar').click()
        letGo = await pressDown(page, box, isMobile)
      } finally {
        release()
      }
      await expect(
        page.getByRole('heading', { level: 1, name: 'Explorar' }),
      ).toBeVisible()
      await letGo()
      await expectOn(page, 'friends')
      await page.goBack()
      await expectOn(page, 'explore')
    },
  )

  for (const [path, asked] of [
    ['/', 'explore'],
    ['/explorar', 'sessions'],
    ['/amigos', 'explore'],
  ] as const)
    test(
      `the bar stays while the first ${TABS[asked]} opens from ${path}`,
      { tag: '@layout' },
      async ({ page }) => {
        const release = await heldPage(page, path)
        try {
          await tab(page, TABS[asked]).click()
          await expect(page.locator('main[aria-busy=true]')).toBeVisible()
          await expect(tab(page, TABS[asked])).toBeVisible()
          await expect.poll(() => markedTab(page)).toBe(asked)
          await tab(page, 'Você').click()
          await expect.poll(() => markedTab(page)).toBe('you')
        } finally {
          release()
        }
        await expect(tab(page, 'Você')).toHaveAttribute('aria-current', 'page')
        await expect(page.locator('main[aria-busy=true]')).toHaveCount(0)
        await page.goBack()
        await expectOn(page, asked)
      },
    )

  test('the keyboard stays on the tab it pressed', async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/')
    await reactHydrated(tab(page, 'Explorar'))
    for (const id of ['explore', 'sessions', 'friends', 'today'] as const) {
      await tab(page, TABS[id]).focus()
      await page.keyboard.press('Enter')
      await expectOn(page, id)
      await expect(tab(page, TABS[id])).toBeFocused()
    }
    await page.keyboard.press('Tab')
    await expect(tab(page, 'Explorar')).toBeFocused()
  })
})

test.describe('before the page hydrates', () => {
  test.use({ serviceWorkers: 'block' })

  /** Início drawn, with its scripts held until `release`. */
  async function unhydrated(page: Page) {
    await loginAsBruno(page)
    const gate = Promise.withResolvers<void>()
    await page.route('**/assets/*.js', async (route) => {
      await gate.promise
      await route.continue().catch(() => undefined)
    })
    await page.goto('/', { waitUntil: 'commit' })
    const menu = page.locator('main button[aria-label^="Opções"]').first()
    await expect(menu).toBeVisible()
    return { menu, release: () => gate.resolve() }
  }

  test(
    'a menu pressed then opens once the page can open it',
    { tag: '@layout' },
    async ({ page }) => {
      const { menu, release } = await unhydrated(page)
      try {
        await menu.click()
        await expect(menu).toHaveAttribute('aria-busy', 'true')
      } finally {
        release()
      }
      await expect(page.getByRole('dialog')).toBeVisible()
      await expect(menu).not.toHaveAttribute('aria-busy')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toBeHidden()
      await expect(menu).toBeFocused()
    },
  )

  test('what she presses after it takes its place', async ({ page }) => {
    const { menu, release } = await unhydrated(page)
    try {
      await menu.click()
      await page.getByRole('heading', { level: 1 }).click()
      await expect(menu).not.toHaveAttribute('aria-busy')
    } finally {
      release()
    }
    await reactHydrated(menu)
    // A frame past the one it would open in.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    )
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})

// The timings: E2E_TRANSITION_LAUNCHES launches of each input, one JSON line
// per command in E2E_TRANSITION_OUT.
// `docs/research/2026-12-27-web-menu-transitions.md` has the procedure.
const launches = Number(process.env.E2E_TRANSITION_LAUNCHES ?? 0)
const out =
  process.env.E2E_TRANSITION_OUT ?? 'test-results/page-transitions.jsonl'
const traced = process.env.E2E_TRANSITION_TRACE === '1'
const still = process.env.E2E_TRANSITION_MOTION === 'reduce'
const NEVER_MS = 4000
/** What was asked for stays this long before the next command. */
const REST_MS = 250

/** Changes of mind: the tab pressed, the one pressed after it, and the time
 * between the two. The first of each is a page not opened yet. */
const CHANGES: readonly (readonly [Tab, Tab, number])[] = [
  ['explore', 'sessions', 100],
  ['friends', 'today', 100],
  ['sessions', 'friends', 40],
  ['explore', 'you', 70],
  ['today', 'friends', 100],
  ['sessions', 'you', 10],
  ['today', 'explore', 130],
  ['friends', 'sessions', 160],
]

/** Each different thing the page showed, without its movement. */
const steps = (samples: readonly Sample[]) => {
  const all = samples.map(({ at, y: _y, look: _look, ...rest }) => ({
    at: Math.round(at - samples[0]!.at),
    says: Object.values(rest).join(' '),
  }))
  return all.filter(({ says }, i) => says !== all[i - 1]?.says)
}

type Box = Awaited<ReturnType<typeof placeOf>>

/** The press alone: where the target is was asked before, so that two follow
 * each other as fast as a hand gives them. */
async function pressAt(page: Page, cdp: CDPSession, box: Box, by: Input) {
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  if (by === 'touch') {
    const touch = (type: string, touchPoints: object[]) =>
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

const enter = async (page: Page) => {
  await page.keyboard.down('Enter')
  await sleep(HOLD_MS)
  await page.keyboard.up('Enter')
}

test(
  'the time of a command on the tabs and on a menu',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_TRANSITION_LAUNCHES to time the tabs')
    test.setTimeout(60_000 + launches * 120_000)
    const phone = info.project.name === 'mobile'
    await loginAsBruno(login)
    const storageState = await login.context().storageState()
    using site = await compressedSite(baseURL!)
    const origin = site.origin.replace('127.0.0.1', 'localhost')

    async function launch(by: Input) {
      const context = await browser.newContext({
        ...contextOptions(info.project.use),
        storageState,
        reducedMotion: still ? 'reduce' : 'no-preference',
        // Its reads are out of reach of the page's slow network.
        serviceWorkers: 'block',
      })
      const page = await context.newPage()
      const cdp = await context.newCDPSession(page)
      await slowDown(cdp, phone)
      await addTransitionProbe(page)
      await page.goto(origin, { waitUntil: 'commit' })
      await page.waitForSelector('nav a[data-tab]')
      await readiness(page)
      await sleep(REST_MS)
      if (traced) await browser.startTracing(page, { categories: CATEGORIES })
      const about = {
        project: info.project.name,
        build: process.env.E2E_TRANSITION_BUILD,
        traced,
        still,
        by,
      }
      const lines: object[] = []
      const places = {} as Record<Tab, Box>
      for (const [id, name] of Object.entries(TABS))
        places[id as Tab] = await placeOf(tab(page, name))

      /** Gives a command and writes what came of its last press. */
      async function command(
        name: string,
        wanted: Wanted,
        give: () => Promise<unknown>,
      ) {
        await forget(page)
        await give()
        const until = Date.now() + NEVER_MS
        const came = async () => {
          const { samples, heard, cost } = await seen(page)
          const at = heard.findLast(({ type }) => type !== 'click')?.at
          return {
            samples,
            heard,
            cost,
            at,
            answer: at ? transitionAnswer(samples, at, wanted) : undefined,
          }
        }
        while (!(await came()).answer?.agree && Date.now() < until)
          await sleep(50)
        await sleep(REST_MS)
        const { samples, heard, cost, at, answer } = await came()
        lines.push({
          ...about,
          name,
          first: lines.length === 0,
          wanted,
          load: loadavg()[0],
          at,
          heard: heard.map(({ type }) => type),
          clicked: heard.find(
            (one) => at && one.type === 'click' && one.at > at,
          )?.at,
          gap: Math.max(
            0,
            ...samples.slice(1).map((one, i) => one.at - samples[i]!.at),
          ),
          frames: samples.length,
          cost,
          ...answer,
          // What it showed one after the other, to tell why one failed.
          seen: answer?.agree && !answer.strayed ? undefined : steps(samples),
        })
      }

      const pageOf = (id: Tab, y?: number): Wanted => ({
        kind: 'page',
        tab: id,
        // A phone's Você starts with its faces.
        page: phone && id === 'you' ? 'Quem está assistindo' : HEADINGS[id],
        y,
      })
      const pressTab = async (id: Tab) => {
        if (by !== 'keyboard') return pressAt(page, cdp, places[id], by)
        await tab(page, TABS[id]).focus()
        return enter(page)
      }
      const visit = (name: string, id: Tab) =>
        command(name, pageOf(id), () => pressTab(id))

      // Each tab, new and then seen.
      for (const id of [
        'explore',
        'sessions',
        'friends',
        'you',
        'today',
      ] as const)
        await visit('new page', id)
      for (const id of ['sessions', 'explore', 'friends', 'today'] as const)
        await visit('seen page', id)

      // Down a page, to another, and back to that place.
      for (const [id, away] of [
        ['explore', 'friends'],
        ['today', 'sessions'],
      ] as const) {
        await visit('seen page', id)
        await page.evaluate(() => scrollTo(0, 600))
        await sleep(REST_MS)
        await visit('seen page', away)
        await command('back', pageOf(id, 600), () => goBack(page))
      }
      await page.evaluate(() => scrollTo(0, 0))

      // The menu of a card, or of her face on the wide bar.
      const menus = {
        card: page.locator('main button[aria-label^="Opções"]').first(),
        ...(!phone && { face: page.locator('nav button').first() }),
      }
      for (const [name, button] of Object.entries(menus))
        for (const turn of ['first', 'again', 'again']) {
          await button.scrollIntoViewIfNeeded()
          await sleep(REST_MS)
          const box = await placeOf(button)
          if (by === 'keyboard') await button.focus()
          await command(`${name} menu, ${turn}`, { kind: 'menu' }, () =>
            by === 'keyboard' ? enter(page) : pressAt(page, cdp, box, by),
          )
          await command(`close the ${name} menu`, { kind: 'closed' }, () =>
            by === 'keyboard'
              ? page.keyboard.press('Escape')
              : pressAt(page, cdp, { x: 8, y: 80, width: 0, height: 0 }, by),
          )
        }

      const clock = await page.evaluate(
        () =>
          performance.timeOrigin + performance.mark('command-clock').startTime,
      )
      if (traced) {
        const { frames, drawn } = readTrace(
          (
            JSON.parse(String(await browser.stopTracing())) as {
              traceEvents: Parameters<typeof readTrace>[0]
            }
          ).traceEvents,
          { name: 'command-clock', at: clock },
        )
        lines.push({ ...about, name: 'trace', frames, drawn })
      }

      // A page not opened yet, and another before it comes.
      if (!traced) {
        await page.goto(origin, { waitUntil: 'commit' })
        await page.waitForSelector('nav a[data-tab]')
        await readiness(page)
        for (const [one, other, gap] of CHANGES) {
          await sleep(REST_MS)
          await command('change of mind', pageOf(other), async () => {
            await pressTab(one)
            await sleep(gap)
            await pressTab(other)
          })
        }
      }
      appendFileSync(
        out,
        lines.map((line) => JSON.stringify(line) + '\n').join(''),
      )
      await context.close()
    }

    for (let turn = 0; turn < launches; turn++)
      for (const by of phone
        ? (['touch'] as const)
        : (['pointer', 'keyboard'] as const))
        await launch(by)
  },
)
