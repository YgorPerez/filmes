// A title's page and its parts on the web (#4437): the last tab she presses is
// the one that opens, and the timings, which opt in with E2E_TITLE_LAUNCHES.

import { appendFileSync, mkdirSync } from 'node:fs'
import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { personRate } from '@filmes/engine'
import { chromium, type Page } from '@playwright/test'
import { readTrace } from '../scripts/command-timing'
import { titleAnswer, type Sample, type Wanted } from '../scripts/title-timing'
import {
  CATEGORIES,
  contextOptions,
  placeOf,
  press,
  pressAt,
  pressKey,
  readiness,
  slowDown,
  type Box,
  type Input,
} from './command-launch'
import { compressedSite } from './compressed-site'
import { posterSite } from './shelf-posters'
import { engineRun, expect, loginAsBruno, reactHydrated, test } from './support'
import { CAST, FILM, pictures, SHOW, SIMILAR } from './title-fixture'
import {
  addTitleProbe,
  forget,
  goBack,
  keptPage,
  seen,
  watchCard,
} from './title-probe'

/** The parts of each title, in the order of its tabs. */
const PARTS = {
  film: ['sobre', 'elenco', 'parecidos'],
  show: ['episodios', 'sobre', 'elenco', 'parecidos'],
} as const
type Kind = keyof typeof PARTS
type Part = (typeof PARTS)[Kind][number]
const TITLES = { film: FILM, show: SHOW }
/** What each part lists at least once it is whole. */
const ITEMS: Record<Part, number> = {
  sobre: 1,
  episodios: 1,
  elenco: CAST,
  parecidos: SIMILAR,
}

const tabOf = (page: Page, part: Part) => page.locator(`#${part}-aba`)

for (const kind of ['film', 'show'] as const)
  test(
    `she changes her mind while the Parecidos of a ${kind} load: the last tab wins`,
    { tag: '@layout' },
    async ({ page }) => {
      await loginAsBruno(page)
      await page.goto(TITLES[kind].path)
      const similar = tabOf(page, 'parecidos')
      await expect(similar).toBeVisible()
      await reactHydrated(similar)
      const gate = Promise.withResolvers<void>()
      await page.route(/\/_serverFn\/|\/assets\/.*\.js/u, async (route) => {
        await gate.promise
        await route.continue().catch(() => undefined)
      })
      const [first] = PARTS[kind]
      try {
        for (const part of ['parecidos', 'elenco', 'parecidos', first] as const)
          await tabOf(page, part).click()
        await expect(tabOf(page, first)).toHaveAttribute(
          'aria-selected',
          'true',
        )
      } finally {
        gate.resolve()
      }
      // The Parecidos go on to their list, out of sight.
      await expect(
        page.locator('#parecidos button', { hasText: /^Filtros/ }),
      ).toBeAttached()
      await expect(page.locator(`#${first}`)).toBeVisible()
      await expect(page.locator('#parecidos')).toBeHidden()
      await expect(page.locator('#elenco')).toBeHidden()
    },
  )

test(
  'two parts pressed fast from the top of a title: the second one opens, and the page stays',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto(FILM.path)
    const similar = tabOf(page, 'parecidos')
    await expect(similar).toBeVisible()
    await reactHydrated(similar)
    const [cast, last] = [
      await placeOf(tabOf(page, 'elenco')),
      await placeOf(similar),
    ]
    const by = info.project.name === 'mobile' ? 'touch' : 'pointer'
    const cdp = await page.context().newCDPSession(page)
    await pressAt(page, cdp, cast, by)
    await pressAt(page, cdp, last, by)
    await expect(similar).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#parecidos')).toBeVisible()
    expect(await page.evaluate(() => scrollY)).toBe(0)
  },
)

test(
  'a tab of a title is marked as she presses it, and gives it back when she lets go elsewhere',
  { tag: '@layout' },
  async ({ page }) => {
    await loginAsBruno(page)
    await page.goto(FILM.path)
    await reactHydrated(tabOf(page, 'elenco'))
    /** The words with the line of the open tab under them. */
    const marked = () =>
      page
        .locator('[data-title-tabs] [role=tab]')
        .evaluateAll((tabs) =>
          tabs
            .filter(
              (tab) =>
                getComputedStyle(tab.firstElementChild!).borderBottomColor !==
                'rgba(0, 0, 0, 0)',
            )
            .map((tab) => tab.textContent),
        )
    const box = await placeOf(tabOf(page, 'elenco'))
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await expect.poll(marked).toEqual(['Elenco'])
    await expect(page.locator('#sobre')).toBeVisible()
    await page.mouse.move(x, y - 150)
    await page.mouse.up()
    await expect.poll(marked).toEqual(['Sobre'])
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.up()
    await expect(page.locator('#elenco')).toBeVisible()
    expect(await marked()).toEqual(['Elenco'])
  },
)

test.describe('a pressed card', () => {
  // A page it opens is out of reach of `route`.
  test.use({ serviceWorkers: 'block' })

  /** Início with the film's card in the middle, and how its poster looks. The
   * film's page waits for `open`. */
  async function cardOf(page: Page) {
    await loginAsBruno(page)
    const gate = Promise.withResolvers<void>()
    await page.route('**/filme/tt*', async (route) => {
      await gate.promise
      await route.continue().catch(() => undefined)
    })
    await page.goto('/')
    const card = page.locator('main li a[href*="/filme/tt"]').first()
    await reactHydrated(card)
    await card.evaluate((one) => one.scrollIntoView({ block: 'center' }))
    const box = await placeOf(card)
    // The page says how it looks at each change: it answers no question while
    // it waits for another one.
    const looks: string[] = []
    await page.exposeFunction('looks', (one: string) => void looks.push(one))
    await card.evaluate((one) => {
      const poster = one.querySelector('.title-card > div > *')!
      let last = ''
      const look = () => {
        const { opacity, scale } = getComputedStyle(poster)
        const now = `${opacity} ${scale === 'none' ? '1' : scale}`
        if (now !== last)
          (window as unknown as { looks: (one: string) => void }).looks(now)
        last = now
        requestAnimationFrame(look)
      }
      look()
    })
    const expectLook = (opacity: string, scale: string) =>
      expect.poll(() => looks.at(-1)).toBe(`${opacity} ${scale}`)
    return {
      card,
      looks,
      expectLook,
      open: () => gate.resolve(),
      at: [box.x + box.width / 2, box.y + box.height / 2] as const,
    }
  }

  test('shrinks as she presses it, dims until its page comes, and is as before on Back', async ({
    page,
  }) => {
    const { card, expectLook, open, at } = await cardOf(page)
    await page.mouse.move(...at)
    await page.mouse.down()
    await expectLook('1', '0.98')
    await page.mouse.up()
    await expectLook('0.6', '0.98')
    open()
    await expect(page.locator('main article h1')).toBeVisible()
    await page.goBack()
    await expect(card).toBeVisible()
    await expect(page.locator('[data-going], [data-pressed]')).toHaveCount(0)
  })

  test('is given back when she stops waiting for the page', async ({
    page,
  }) => {
    const { card, expectLook } = await cardOf(page)
    await card.click({ noWaitAfter: true })
    await expectLook('0.6', '0.98')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Page.stopLoading')
    await expectLook('1', '1')
    // And the next press is another one.
    await card.click({ noWaitAfter: true })
    await expectLook('0.6', '0.98')
  })

  test('does not dim when she lets go elsewhere or opens a new tab, and Enter dims it', async ({
    page,
  }) => {
    const { card, looks, expectLook, at } = await cardOf(page)
    const [x, y] = at
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y - 250, { steps: 4 })
    await page.mouse.up()
    await expectLook('1', '1')
    for (const press of [
      { modifiers: ['ControlOrMeta' as const] },
      { button: 'middle' as const },
    ]) {
      const tab = page.context().waitForEvent('page')
      await card.click({ ...press, noWaitAfter: true })
      await (await tab).close()
      await expectLook('1', '1')
    }
    expect(looks.filter((look) => !look.startsWith('1 '))).toEqual([])
    await card.focus()
    await page.keyboard.press('Enter')
    await expectLook('0.6', '0.98')
  })

  test('only dims under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const { card, expectLook } = await cardOf(page)
    await card.click({ noWaitAfter: true })
    await expectLook('0.6', '1')
  })

  test('the router opens dims too, and is given back', async ({ page }) => {
    await loginAsBruno(page)
    await page.goto(FILM.path + '#parecidos')
    const card = page.locator('#parecidos li a[href*="/filme/tt"]').first()
    await reactHydrated(card)
    await card.evaluate((one) => {
      const going: (string | null)[] = []
      new MutationObserver(() =>
        going.push(one.getAttribute('data-going')),
      ).observe(one, { attributeFilter: ['data-going'] })
      Object.assign(window, { going })
    })
    await card.click()
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { going: unknown[] }).going),
      )
      .toEqual(['', null])
  })

  test(
    'does not dim under a finger that scrolls or holds it',
    {
      tag: '@layout',
    },
    async ({ page }, info) => {
      test.skip(info.project.name !== 'mobile', 'Only the phone is touched')
      const { looks, expectLook, at } = await cardOf(page)
      const cdp = await page.context().newCDPSession(page)
      const touch = (type: string, y?: number) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: y === undefined ? [] : [{ x: at[0], y }],
        } as never)
      await touch('touchStart', at[1])
      for (const up of [10, 40, 80, 120]) await touch('touchMove', at[1] - up)
      await touch('touchEnd')
      await expectLook('1', '1')
      const { y } = (await page
        .locator('main li a[href*="/filme/tt"]')
        .first()
        .boundingBox())!
      await touch('touchStart', y + 40)
      await expect(page.getByRole('dialog')).toBeVisible()
      await touch('touchEnd')
      await expectLook('1', '1')
      expect(looks.filter((look) => !look.startsWith('1 '))).toEqual([])
    },
  )
})

// The timings: E2E_TITLE_LAUNCHES launches of each input, one JSON line per
// command in E2E_TITLE_OUT. `docs/research/2026-12-27-web-title-pages.md` has
// the procedure.
const launches = Number(process.env.E2E_TITLE_LAUNCHES ?? 0)
const out = process.env.E2E_TITLE_OUT ?? 'test-results/title-pages.jsonl'
const traced = process.env.E2E_TITLE_TRACE === '1'
/** Playwright turns off the browser's back/forward cache, which a real visit
 * has. */
const caches = process.env.E2E_TITLE_BFCACHE === '1'
const NEVER_MS = 5000
/** What was asked for stays this long before the next command. */
const REST_MS = 250

/** Films Bruno had not rated, so that Início has its shelves (`home.e2e.ts`). */
const MORE = [
  'tt9005501',
  'tt9005502',
  'tt9005503',
  'tt9005504',
  'tt9005801',
  'tt9005802',
  'tt9005803',
  'tt9028401',
  'tt9028402',
]

/** The tabs in the order she presses them, each beside the one before it: an
 * arrow of the keyboard gives the same steps. */
const WALK: Record<Kind, readonly Part[]> = {
  film: ['elenco', 'parecidos', 'sobre', 'elenco', 'parecidos', 'elenco'],
  show: ['sobre', 'elenco', 'parecidos', 'episodios', 'sobre', 'elenco'],
}
/** On her next visit: up to the Parecidos, which wait for the change. */
const BEFORE: Record<Kind, readonly Part[]> = {
  film: ['elenco'],
  show: ['sobre', 'elenco'],
}
/** Changes of mind after them: a tab, the one after it, and the time between
 * the two. */
const CHANGES: Record<Kind, readonly (readonly [Part, Part, number])[]> = {
  film: [
    ['parecidos', 'elenco', 10],
    ['sobre', 'elenco', 40],
    ['parecidos', 'sobre', 100],
  ],
  show: [
    ['parecidos', 'elenco', 10],
    ['sobre', 'episodios', 40],
    ['parecidos', 'elenco', 100],
  ],
}

const write = (lines: readonly object[]) =>
  appendFileSync(out, lines.map((line) => JSON.stringify(line) + '\n').join(''))

/** Each different thing the page showed. */
const steps = (samples: readonly Sample[]) => {
  const all = samples.map(({ at, ...rest }) => ({
    at: Math.round(at - samples[0]!.at),
    says: JSON.stringify(rest),
  }))
  return all.filter(({ says }, i) => says !== all[i - 1]?.says)
}

test(
  'the time of a command on a title and its parts',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_TITLE_LAUNCHES to time the titles')
    test.setTimeout(120_000 + launches * 240_000)
    const phone = info.project.name === 'mobile'
    await engineRun((engine) =>
      engine.run(
        personRate({
          person: 'bruno',
          ratings: MORE.map((film) => ({ film, rating: 6 })),
        }),
      ),
    )
    await loginAsBruno(login)
    const storageState = await login.context().storageState()
    // The server measures what is like a title once: no timing waits for it.
    const names = {} as Record<Kind, string>
    for (const kind of ['film', 'show'] as const) {
      await login.goto(TITLES[kind].path)
      names[kind] = (await login.locator('main h1').textContent())!
      await tabOf(login, 'parecidos').click()
      await expect(login.locator('#parecidos li')).toHaveCount(SIMILAR)
    }
    using site = await compressedSite(baseURL!)
    const origin = site.origin.replace('127.0.0.1', 'localhost')
    mkdirSync(info.outputDir, { recursive: true })
    using posters = await posterSite(await browser.newPage(), info.outputDir)
    await Promise.all(
      pictures().map(({ id, width }) => posters.draw(id, width)),
    )
    await using chrome = await chromium.launch({
      channel: 'chrome',
      ignoreDefaultArgs: caches ? ['--disable-back-forward-cache'] : [],
      args: [
        `--host-resolver-rules=MAP image.tmdb.org:443 127.0.0.1:${posters.port}, MAP www.youtube-nocookie.com ~NOTFOUND`,
        '--ignore-certificate-errors',
      ],
    })
    // Those of Início are drawn as this first look asks for them.
    await using first = await chrome.newContext({
      ...contextOptions(info.project.use),
      storageState,
      serviceWorkers: 'block',
    })
    const warm = await first.newPage()
    await warm.goto(origin)
    await readiness(warm)
    for (const kind of ['film', 'show'] as const) {
      await warm
        .locator(`main li a[href="${TITLES[kind].path}"]`)
        .first()
        .evaluate((one) => one.scrollIntoView({ block: 'center' }))
      await readiness(warm)
    }

    async function launch(by: Input) {
      const context = await chrome.newContext({
        ...contextOptions(info.project.use),
        storageState,
        // Its reads are out of reach of the page's slow network.
        serviceWorkers: 'block',
      })
      context.setDefaultTimeout(20_000)
      const page = await context.newPage()
      const cdp = await context.newCDPSession(page)
      await slowDown(cdp, phone)
      await addTitleProbe(page)
      // A phone already invited to install the app, as on most visits: the
      // invite asks for the APK, and the browser keeps no page that did.
      await page.addInitScript(() =>
        localStorage.setItem('filmes:instalar-agora-nao', '1'),
      )
      const home = async () => {
        await page.waitForSelector('nav a[data-tab]')
        await readiness(page)
        await sleep(REST_MS)
      }
      await page.goto(origin, { waitUntil: 'commit' })
      await home()
      if (traced) await chrome.startTracing(page, { categories: CATEGORIES })
      const lines: { name: string; at?: number; ready?: number | null }[] = []
      const clocks: number[] = []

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
          const all = await seen(page)
          const at = all.heard.findLast(
            ({ type }) => !['click', 'left', 'held'].includes(type),
          )?.at
          return {
            ...all,
            at,
            answer: at ? titleAnswer(all.samples, at, wanted) : undefined,
          }
        }
        while ((await came()).answer?.art == null && Date.now() < until)
          await sleep(50)
        await sleep(REST_MS)
        const { samples, heard, cost, similar, at, answer } = await came()
        const left = heard.find(({ type }) => type === 'left')?.at
        const held = heard.find(({ type }) => type === 'held')?.at
        const frames = [...(left ? [left] : []), ...samples.map(({ at }) => at)]
        lines.push({
          project: info.project.name,
          by,
          traced,
          build: process.env.E2E_TITLE_BUILD,
          round: process.env.E2E_TITLE_ROUND,
          name,
          first: lines.length === 0,
          wanted,
          load: loadavg()[0],
          at,
          heard: heard.map(({ type }) => type),
          /** The card she pressed showed it. */
          held: held && at && held - at,
          gap: Math.max(
            0,
            ...frames.slice(1).map((one, i) => one - frames[i]!),
          ),
          frames: samples.length,
          cost,
          similar: wanted.kind === 'title' && similar && at && similar - at,
          ...answer,
          ...(name === 'back' && (await keptPage(page))),
          seen: answer?.agree && !answer.stale ? undefined : steps(samples),
        } as (typeof lines)[number])
        // As it comes: a launch that fails keeps what it measured.
        if (!traced) write(lines.slice(-1))
        if (traced)
          clocks.push(
            await page.evaluate(
              (mark) =>
                performance.timeOrigin + performance.mark(mark).startTime,
              `title-clock-${lines.length}`,
            ),
          )
      }

      const cardOf = (path: string) =>
        page.locator(`main li a[href="${path}"]`).first()
      const titleOf = (path: string, name: string): Wanted => ({
        kind: 'title',
        title: `${path} ${name}`,
      })
      /** Brings the card to the middle; where it is then. */
      async function show(path: string) {
        const card = cardOf(path)
        await card.evaluate((one) => one.scrollIntoView({ block: 'center' }))
        await watchCard(page, path)
        await sleep(REST_MS)
        const { samples } = await seen(page)
        return { card, at: samples.at(-1)!.card! }
      }

      /** Waits for every tab of the open title to be alive; how to press them,
       * and to change her mind. */
      async function tabsOf(kind: Kind) {
        const parts: readonly Part[] = PARTS[kind]
        await tabOf(page, 'parecidos').waitFor()
        await tabOf(page, 'parecidos').evaluate(async (tab) => {
          const alive = () =>
            Object.keys(tab).some((key) => key.startsWith('__reactProps$'))
          while (!alive()) await new Promise(requestAnimationFrame)
        })
        if (by === 'keyboard') await tabOf(page, parts[0]!).focus()
        let on = parts[0]!
        /** Presses them in turn, `gap` ms apart, where they are before it. */
        async function presses(asked: readonly Part[], gap: number) {
          const boxes: Box[] = []
          for (const part of asked) boxes.push(await placeOf(tabOf(page, part)))
          return async () => {
            for (const [i, part] of asked.entries()) {
              if (i) await sleep(gap)
              const next = parts[(parts.indexOf(on) + 1) % parts.length]
              on = part
              if (by !== 'keyboard') await pressAt(page, cdp, boxes[i]!, by)
              else
                await pressKey(page, part === next ? 'ArrowRight' : 'ArrowLeft')
            }
          }
        }
        return async (name: string, asked: readonly Part[], gap = 0) => {
          const part = asked.at(-1)!
          await command(
            name,
            { kind: 'part', part, items: ITEMS[part] },
            await presses(asked, gap),
          )
        }
      }

      async function visit(kind: Kind, turn: 'new' | 'again') {
        const { path } = TITLES[kind]
        const { card, at } = await show(path)
        await command(
          `open a ${kind}, ${turn}`,
          titleOf(path, names[kind]),
          () => press(page, cdp, card, by),
        )
        const go = await tabsOf(kind)
        // The tabs at the top of the window, as she reads a part.
        await page
          .locator('[data-title-tabs]')
          .evaluate((bar) =>
            scrollTo(
              0,
              scrollY + bar.parentElement!.getBoundingClientRect().top,
            ),
          )
        await sleep(REST_MS)
        const opened = new Set<Part>([PARTS[kind][0]])
        const walk = turn === 'new' ? WALK[kind] : BEFORE[kind]
        for (const part of walk) {
          await go(`${opened.has(part) ? 'seen' : 'new'} part, ${part}`, [part])
          opened.add(part)
        }
        // The list of the Parecidos did not load in this document yet.
        if (turn === 'again')
          await go('change of mind, loading', ['parecidos', walk.at(-1)!], 40)
        else
          for (const [one, other, gap] of CHANGES[kind])
            await go('change of mind', [one, other], gap)

        // The page's own link says Explorar when Início opened it: the way
        // back to the card is the browser's.
        await command('back', { kind: 'card', at }, () => goBack(page))
        await home()
      }

      for (const turn of ['new', 'again'] as const)
        for (const kind of ['film', 'show'] as const) await visit(kind, turn)

      // Two tabs from the top of a page just opened, where the first one she
      // presses brings its part up under the tabs.
      await page.goto(origin + FILM.path, { waitUntil: 'commit' })
      const go = await tabsOf('film')
      await sleep(REST_MS)
      await go('change of mind, first press', ['elenco', 'parecidos'], 40)

      if (traced) {
        const { traceEvents } = JSON.parse(
          String(await chrome.stopTracing()),
        ) as { traceEvents: Parameters<typeof readTrace>[0] }
        for (const [i, line] of lines.entries()) {
          const { frames } = readTrace(traceEvents, {
            name: `title-clock-${i + 1}`,
            at: clocks[i]!,
          })
          const [from, to] = [line.at ?? 0, (line.at ?? 0) + (line.ready ?? 0)]
          Object.assign(line, {
            work: frames
              .filter(({ at }) => at > from && at <= to)
              .map(({ work }) => work),
          })
        }
      }
      if (traced) write(lines)
      await context.close()
    }

    for (let turn = 0; turn < launches; turn++)
      for (const by of phone
        ? (['touch'] as const)
        : (['pointer', 'keyboard'] as const))
        await launch(by)
  },
)
