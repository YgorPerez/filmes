// The tabs, their pages and the menus on the web (#4431): what a press asks
// for is what comes, and the timings, which opt in with E2E_TRANSITION_LAUNCHES.

import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import type {
  Browser,
  BrowserContextOptions,
  Locator,
  Page,
} from '@playwright/test'
import { longestGap } from '../scripts/command-timing'
import {
  transitionAnswer,
  type Sample,
  type Wanted,
} from '../scripts/transition-timing'
import {
  CATEGORIES,
  placeOf,
  pressAt,
  pressKey,
  slowDown,
  type Box,
  type Input,
} from './command-launch'
import {
  arrive,
  endTrace,
  inputsOf,
  launchContext,
  timedSite,
  waitUntil,
  writeLines,
} from './timing-launch'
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
/** What the ⋯ of a card opens, and her face on the wide bar. */
type Menu = 'card' | 'face'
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

/** What the launches share. */
interface Stage {
  readonly browser: Browser
  readonly origin: string
  readonly context: BrowserContextOptions
  readonly project: string
}

/** Início on the profile's network and processor. */
async function openTabs({ browser, origin, ...stage }: Stage, by: Input) {
  const context = await browser.newContext(stage.context)
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  const phone = stage.project === 'mobile'
  await slowDown(cdp, phone)
  await addTransitionProbe(page)
  await arrive(page, origin)
  await sleep(REST_MS)
  if (traced) await browser.startTracing(page, { categories: CATEGORIES })
  const places = {} as Record<Tab, Box>
  for (const [id, name] of Object.entries(TABS))
    places[id as Tab] = await placeOf(tab(page, name))
  return {
    page,
    cdp,
    by,
    phone,
    places,
    about: {
      project: stage.project,
      build: process.env.E2E_TRANSITION_BUILD,
      traced,
      still,
      by,
    },
    lines: [] as object[],
  }
}
type Visit = Awaited<ReturnType<typeof openTabs>>

/** What came so far of the last command. */
async function outcome(page: Page, wanted: Wanted) {
  const all = await seen(page)
  const at = all.heard.findLast(({ type }) => type !== 'click')?.at
  return {
    ...all,
    at,
    answer: at ? transitionAnswer(all.samples, at, wanted) : undefined,
  }
}

/** Gives a command and writes what came of its last press. */
async function command(
  { page, about, lines }: Visit,
  name: string,
  wanted: Wanted,
  give: () => Promise<unknown>,
) {
  await forget(page)
  await give()
  await waitUntil(NEVER_MS, async () => {
    const { answer } = await outcome(page, wanted)
    return answer?.agree === true
  })
  await sleep(REST_MS)
  const { samples, heard, cost, at, answer } = await outcome(page, wanted)
  lines.push({
    ...about,
    name,
    first: lines.length === 0,
    wanted,
    load: loadavg()[0],
    at,
    heard: heard.map(({ type }) => type),
    clicked: heard.find((one) => at && one.type === 'click' && one.at > at)?.at,
    gap: longestGap(samples),
    frames: samples.length,
    cost,
    ...answer,
    // What it showed one after the other, to tell why one failed.
    seen: answer?.agree && !answer.strayed ? undefined : steps(samples),
  })
}

const pageOf = ({ phone }: Visit, id: Tab, y?: number): Wanted => ({
  kind: 'page',
  tab: id,
  // A phone's Você starts with its faces.
  page: phone && id === 'you' ? 'Quem está assistindo' : HEADINGS[id],
  y,
})

async function pressTab({ page, cdp, by, places }: Visit, id: Tab) {
  if (by !== 'keyboard') return pressAt(page, cdp, places[id], by)
  await tab(page, TABS[id]).focus()
  return pressKey(page, 'Enter')
}

const visitTab = (visit: Visit, name: string, id: Tab) =>
  command(visit, name, pageOf(visit, id), () => pressTab(visit, id))

/** Down a page, to another, and back to that place. */
async function leaveAndReturn(visit: Visit) {
  const { page } = visit
  for (const [id, away] of [
    ['explore', 'friends'],
    ['today', 'sessions'],
  ] as const) {
    await visitTab(visit, 'seen page', id)
    await page.evaluate(() => scrollTo(0, 600))
    await sleep(REST_MS)
    await visitTab(visit, 'seen page', away)
    await command(visit, 'back', pageOf(visit, id, 600), () => goBack(page))
  }
  await page.evaluate(() => scrollTo(0, 0))
}

/** What opens a menu. */
const menuButton = (page: Page, name: Menu): Locator =>
  page
    .locator(
      name === 'card' ? 'main button[aria-label^="Opções"]' : 'nav button',
    )
    .first()

async function openMenu(visit: Visit, name: Menu, turn: string) {
  const { page, cdp, by } = visit
  const button = menuButton(page, name)
  await button.scrollIntoViewIfNeeded()
  await sleep(REST_MS)
  const box = await placeOf(button)
  if (by === 'keyboard') await button.focus()
  await command(visit, `${name} menu, ${turn}`, { kind: 'menu' }, () =>
    by === 'keyboard' ? pressKey(page, 'Enter') : pressAt(page, cdp, box, by),
  )
}

/** Opens a menu and closes it, three times. */
async function openAndClose(visit: Visit, name: Menu) {
  const { page, cdp, by } = visit
  for (const turn of ['first', 'again', 'again']) {
    await openMenu(visit, name, turn)
    await command(visit, `close the ${name} menu`, { kind: 'closed' }, () =>
      by === 'keyboard'
        ? page.keyboard.press('Escape')
        : pressAt(page, cdp, { x: 8, y: 80, width: 0, height: 0 }, by),
    )
  }
}

/** A page not opened yet, and another before it comes. */
async function changeMind(visit: Visit, origin: string) {
  await arrive(visit.page, origin)
  for (const [one, other, gap] of CHANGES) {
    await sleep(REST_MS)
    await command(visit, 'change of mind', pageOf(visit, other), async () => {
      await pressTab(visit, one)
      await sleep(gap)
      await pressTab(visit, other)
    })
  }
}

async function launch(stage: Stage, by: Input) {
  const visit = await openTabs(stage, by)
  const { page, phone, about, lines } = visit
  // Each tab, new and then seen.
  for (const id of ['explore', 'sessions', 'friends', 'you', 'today'] as const)
    await visitTab(visit, 'new page', id)
  for (const id of ['sessions', 'explore', 'friends', 'today'] as const)
    await visitTab(visit, 'seen page', id)
  await leaveAndReturn(visit)
  await openAndClose(visit, 'card')
  if (!phone) await openAndClose(visit, 'face')
  if (traced) {
    const { frames, drawn } = await endTrace(stage.browser, page)
    lines.push({ ...about, name: 'trace', frames, drawn })
  } else await changeMind(visit, stage.origin)
  writeLines(out, lines)
  await page.context().close()
}

/** A menu on an Início just opened, before any other page brought its files (#4693). */
async function launchMenu(stage: Stage, by: Input, name: Menu) {
  const visit = await openTabs(stage, by)
  await openMenu(visit, name, 'new Início')
  writeLines(
    out,
    visit.lines.map((line) => ({ ...line, first: false })),
  )
  await visit.page.context().close()
}

test(
  'the time of a command on the tabs and on a menu',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_TRANSITION_LAUNCHES to time the tabs')
    test.setTimeout(60_000 + launches * 120_000)
    await loginAsBruno(login)
    const storageState = await login.context().storageState()
    using site = await timedSite(baseURL!)
    const phone = info.project.name === 'mobile'
    const stage: Stage = {
      browser,
      origin: site.origin,
      context: {
        ...launchContext(info.project.use, storageState),
        reducedMotion: still ? 'reduce' : 'no-preference',
      },
      project: info.project.name,
    }
    for (let turn = 0; turn < launches; turn++)
      for (const by of inputsOf(phone)) {
        await launch(stage, by)
        if (traced) continue
        await launchMenu(stage, by, 'card')
        if (!phone) await launchMenu(stage, by, 'face')
      }
  },
)
